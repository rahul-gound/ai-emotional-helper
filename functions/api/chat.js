import {
  createChatStreamParser,
  enrichCanvasWithBrowserMedia,
  extractCanvasArtifact,
  extractPartialCanvasDraft,
  extractThinkingAndReply,
  prepareChatPayload,
  resolveChatProviderConfig,
  stitchCanvasContinuation,
} from '../../shared/companion.js'
import { extractOpenUiBlock } from '../../shared/openui.js'
import { detectBrowserIntent, extractUrlsFromTurn, resolvePluginPrefs } from '../../shared/plugins.js'
import { runBrowserReaderAgent, runInteractiveBrowserSession } from '../../shared/browserAgent.js'
import {
  extractStudentMemories,
  heuristicPredictState,
  predictStudentState,
} from '../../shared/clef.js'
import { detectCrisisFromTurn } from '../../shared/safety.js'
import { searchWeb } from '../../shared/search.js'
import {
  buildRouterPlan,
  classifyChatTask,
  estimateRequestTokens,
  executeRoutedCompletion,
  getGroqConfig,
  openRoutedStream,
} from '../../shared/groqRouter.js'
import { isAuthConfigured, readAuthUserFromCookieHeader } from '../../shared/auth.js'
import {
  getMemoriesForOwner,
  getRecentCrossChatContext,
  isTursoConfigured,
  ownerKeyFor,
  syncChatTurn,
  upsertMemoriesForOwner,
} from '../../shared/db.js'

async function safePromise(promise, fallbackValue, label) {
  try {
    return await promise
  } catch (err) {
    console.warn(`Non-fatal ${label} error:`, err?.message || err)
    return fallbackValue
  }
}

async function fetchCompletionWithTimeout(provider, prepared, stream, timeoutMs = 85000) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(`${provider.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${provider.apiKey}`,
      },
      body: JSON.stringify({
        model: provider.model,
        temperature: prepared.temperature,
        max_tokens: prepared.maxTokens,
        stream,
        messages: [
          { role: 'system', content: prepared.systemPrompt },
          ...prepared.modelMessages,
        ],
      }),
      signal: controller.signal,
    })
  } finally {
    clearTimeout(timer)
  }
}

export async function onRequestPost(context) {
  try {
    const body = await context.request.json()
    const rawMessages = Array.isArray(body?.messages) ? body.messages : []
    if (!rawMessages.length) return json({ error: 'Invalid messages' }, 400)

    const { apiKey } = resolveChatProviderConfig(context.env)
    const groqCfg = getGroqConfig(context.env)
    if (!apiKey && !groqCfg.apiKey) {
      return json({ error: 'AI API key is not configured on the server.' }, 500)
    }

    const authUser = await safePromise(
      readAuthUserFromCookieHeader(context.request.headers.get('cookie') || '', context.env),
      null,
      'auth'
    )
    if (!authUser && isAuthConfigured(context.env) && isTursoConfigured(context.env)) {
      return json({ error: 'Please log in or create an account to chat with Ocita.' }, 401)
    }
    const ownerId = ownerKeyFor({ userId: authUser?.id, deviceId: body.deviceId })

    const clefMessages =
      Array.isArray(body?.attachments) && body.attachments.length > 0
        ? rawMessages.map((m, idx) =>
            idx === rawMessages.length - 1 && m?.role === 'user'
              ? { ...m, attachments: body.attachments }
              : m
          )
        : rawMessages

    const wantsStream = body?.stream === true

    const prepareTurn = async (resumeOverride = null, onBrowserStep = null) => {
      const [existingMemories, crossChatContext, prediction] = await Promise.all([
        safePromise(getMemoriesForOwner(context.env, ownerId), [], 'getMemories'),
        safePromise(
          getRecentCrossChatContext(context.env, ownerId, body.sessionId),
          [],
          'crossChatContext'
        ),
        safePromise(
          predictStudentState({ messages: clefMessages, env: context.env }),
          heuristicPredictState(clefMessages),
          'predictStudentState'
        ),
      ])

      const preSafety = detectCrisisFromTurn(clefMessages, body?.attachments)
      const isCrisisPre = body.crisis === true || preSafety.detected
      const skipMemoryExtract = isCrisisPre || prediction.wantCanvas !== 'none'
      const pluginPrefs = resolvePluginPrefs(body?.plugins)
      const turnUrls = extractUrlsFromTurn(clefMessages)
      const wantLiveBrowser =
        !isCrisisPre &&
        pluginPrefs.browser &&
        prediction.wantCanvas === 'none' &&
        detectBrowserIntent(clefMessages, turnUrls)

      const [searchData, extractedMemories] = await Promise.all([
        !isCrisisPre && prediction.needsSearch && prediction.searchQuery
          ? safePromise(
              searchWeb({ query: prediction.searchQuery, env: context.env }),
              { results: [], provider: 'none', query: '' },
              'searchWeb'
            )
          : Promise.resolve({ results: [], provider: 'none', query: '' }),
        !skipMemoryExtract
          ? safePromise(
              extractStudentMemories({
                messages: clefMessages,
                existingMemories,
                env: context.env,
              }),
              [],
              'extractMemories'
            )
          : Promise.resolve([]),
      ])

      let liveBrowserArtifact = null
      let browserContext = { enabled: false, pages: [], images: [], providers: [] }

      if (wantLiveBrowser && !resumeOverride) {
        liveBrowserArtifact = await safePromise(
          runInteractiveBrowserSession({
            messages: clefMessages,
            url: turnUrls[0] || '',
            sessionId: typeof body.sessionId === 'string' && body.sessionId ? body.sessionId : 'default',
            env: context.env,
            onStep: onBrowserStep,
          }),
          null,
          'interactiveBrowser'
        )
        if (liveBrowserArtifact) {
          browserContext = {
            enabled: true,
            attemptedUrl: turnUrls[0] || liveBrowserArtifact.currentUrl || '',
            runnerConnected: Boolean(liveBrowserArtifact.runnerConnected),
            awaitingLogin: liveBrowserArtifact.status === 'awaiting_user_login',
            pages: liveBrowserArtifact.pages || [],
            images: liveBrowserArtifact.images || [],
            steps: liveBrowserArtifact.steps || [],
            providers: [liveBrowserArtifact.runnerConnected ? 'chromium_runner' : 'browser_agent'],
          }
        }
      } else if (!isCrisisPre && pluginPrefs.browser) {
        browserContext = await safePromise(
          runBrowserReaderAgent({
            messages: clefMessages,
            wantCanvas: prediction.wantCanvas,
            searchQuery: searchData.query || prediction.searchQuery,
            searchResults: searchData.results,
            env: context.env,
            plugins: pluginPrefs,
            crisis: isCrisisPre,
          }),
          { enabled: false, pages: [], images: [], providers: [] },
          'browserReaderAgent'
        )
      }

      if (extractedMemories.length && ownerId) {
        await safePromise(
          upsertMemoriesForOwner(context.env, ownerId, extractedMemories),
          false,
          'upsertMemories'
        )
      }

      const latestMemories =
        extractedMemories.length && ownerId
          ? await safePromise(
              getMemoriesForOwner(context.env, ownerId),
              existingMemories,
              'reloadMemories'
            )
          : existingMemories

      const effectiveBody = resumeOverride ? { ...body, resumeDraft: resumeOverride } : body
      const prepared = prepareChatPayload(effectiveBody, prediction, {
        userName: authUser?.name,
        memories: latestMemories,
        crossChatContext,
        searchResults: searchData.results,
        searchQuery: searchData.query,
        browserContext,
      })

      return { prediction, searchData, browserContext, liveBrowserArtifact, latestMemories, prepared }
    }

    if (!wantsStream) {
      const { prediction, searchData, browserContext, liveBrowserArtifact, latestMemories, prepared } = await prepareTurn()
      if (prepared.error) return json({ error: prepared.error }, 400)

      const hasImageAttachments =
        Array.isArray(body?.attachments) && body.attachments.some((a) => a?.kind === 'image')
      const preferFast =
        !hasImageAttachments && prepared.wantCanvas === 'none' && !prepared.crisis
      const provider = resolveChatProviderConfig(context.env, { preferFast })
      const taskClass = classifyChatTask({
        messages: prepared.messages,
        wantCanvas: prepared.wantCanvas,
        crisis: prepared.crisis,
        shouldChallenge: Boolean(prediction?.shouldChallenge),
        hasSearchResults: searchData.results.length > 0,
        hasAttachments: Array.isArray(body?.attachments) && body.attachments.length > 0,
        hasBrowserContext: Boolean(browserContext?.pages?.length),
      })
      const estimatedTokens = estimateRequestTokens({
        systemPrompt: prepared.systemPrompt,
        messages: prepared.modelMessages,
        maxTokens: prepared.maxTokens,
      })
      const routerPlan = buildRouterPlan({
        env: context.env,
        primaryConfig: provider,
        taskClass,
        estimatedTokens,
        hasImageAttachments,
        maxTokens: prepared.maxTokens,
      })

      let routedOut
      try {
        routedOut = await executeRoutedCompletion({
          plan: routerPlan,
          systemPrompt: prepared.systemPrompt,
          messages: prepared.modelMessages,
          temperature: prepared.temperature,
          maxTokens: prepared.maxTokens,
        })
      } catch (err) {
        console.error('CF routed AI error:', err?.message || err)
        return json({ error: 'AI response unavailable' }, 502)
      }

      const usedModel = routedOut.routedBy.model
      const usedProvider = routedOut.routedBy.provider
      const msg = { content: routedOut.content, reasoning_content: routedOut.reasoning }
      const data = { usage: routedOut.usage }
      const stitchedRaw =
        body?.resumeDraft?.rawPrefix && !/<canvas\b/i.test(msg?.content || '')
          ? stitchCanvasContinuation(body.resumeDraft.rawPrefix, msg?.content || '')
          : msg?.content || ''

      const { reply: cleanedReply, thinking } = extractThinkingAndReply(
        stitchedRaw,
        prepared.severe,
        msg?.reasoning_content
      )
      const { reply: afterCanvasReply, artifact: rawArtifact } = extractCanvasArtifact(cleanedReply)
      const enrichedCanvas = !prepared.crisis
        ? enrichCanvasWithBrowserMedia(rawArtifact, browserContext)
        : null
      const artifact = !prepared.crisis ? enrichedCanvas || liveBrowserArtifact : null
      const { reply, openuiAst } =
        !prepared.crisis && !artifact
          ? extractOpenUiBlock(afterCanvasReply)
          : { reply: afterCanvasReply, openuiAst: null }

      const finalReply =
        reply ||
        (openuiAst ? 'Put this together visually for you below.' : '') ||
        (body?.resumeDraft?.partialReply || '')
      if (!finalReply && !artifact && !openuiAst) return json({ error: 'Empty reply' }, 502)

      const safeThinking = prepared.crisis ? '' : thinking
      const lastUserMsg = [...prepared.messages].reverse().find((m) => m.role === 'user')
      await safePromise(
        syncChatTurn(context.env, {
          ownerId,
          sessionId: body.sessionId,
          title: body.sessionTitle,
          userMessage: lastUserMsg
            ? {
                id: body.lastUserMessageId,
                content: lastUserMsg.content,
                at: Date.now(),
                crisis: prepared.crisis,
              }
            : null,
          assistantMessage: {
            content: finalReply,
            at: Date.now() + 1,
            options: prepared.crisis ? [] : prediction.options,
            inviteGame: prepared.crisis ? 'none' : prediction.inviteGame,
            inviteBreathing: prepared.crisis ? false : prediction.inviteBreathing,
            artifact: prepared.crisis ? null : artifact,
            thinking: safeThinking || undefined,
          },
          prediction,
        }),
        false,
        'syncChatTurn'
      )

      return json(
        {
          reply: finalReply,
          thinking: safeThinking || undefined,
          artifact: prepared.crisis ? null : artifact,
          openui: prepared.crisis ? null : openuiAst,
          mood: prediction.mood,
          angerScore: prediction.angerScore,
          approach: prediction.approach,
          options: prepared.crisis ? [] : prediction.options,
          inviteGame: prepared.crisis ? 'none' : prediction.inviteGame,
          inviteBreathing: prepared.crisis ? false : prediction.inviteBreathing,
          memories: latestMemories,
          searchSources: prepared.crisis
            ? []
            : [
                ...searchData.results.map((r) => ({ title: r.title, url: r.url })),
                ...(browserContext.pages || []).map((p) => ({ title: p.title, url: p.url })),
              ].slice(0, 6),
          groundedImagesCount: prepared.crisis ? 0 : (browserContext.images || []).length,
          economizer: prepared.economizerStats,
          predictor: prediction.source,
          provider: usedProvider,
          model: usedModel,
          routedBy: { ...routedOut.routedBy, taskClass },
          usage: data.usage ?? null,
        },
        200
      )
    }

    const encoder = new TextEncoder()
    const streamBody = new ReadableStream({
      async start(controller) {
        const emit = (payload) => {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`))
        }
        const heartbeatTimer = setInterval(() => {
          try {
            controller.enqueue(encoder.encode(': ping\n\n'))
          } catch {
            clearInterval(heartbeatTimer)
          }
        }, 10000)

        try {
          emit({ type: 'status', stage: 'thinking' })
          const { prediction, searchData, browserContext, liveBrowserArtifact, latestMemories, prepared } = await prepareTurn(
            null,
            (snap) => {
              emit({ type: 'status', stage: 'browser' })
              if (snap) emit({ type: 'browser_step', artifact: snap })
            }
          )
          if (prepared.error) {
            clearInterval(heartbeatTimer)
            emit({ type: 'error', error: prepared.error })
            controller.close()
            return
          }

          const hasImageAttachments =
            Array.isArray(body?.attachments) && body.attachments.some((a) => a?.kind === 'image')
          const preferFast =
            !hasImageAttachments && prepared.wantCanvas === 'none' && !prepared.crisis
          const provider = resolveChatProviderConfig(context.env, { preferFast })
          const taskClass = classifyChatTask({
            messages: prepared.messages,
            wantCanvas: prepared.wantCanvas,
            crisis: prepared.crisis,
            shouldChallenge: Boolean(prediction?.shouldChallenge),
            hasSearchResults: searchData.results.length > 0,
            hasAttachments: Array.isArray(body?.attachments) && body.attachments.length > 0,
            hasBrowserContext: Boolean(browserContext?.pages?.length),
          })
          const estimatedTokens = estimateRequestTokens({
            systemPrompt: prepared.systemPrompt,
            messages: prepared.modelMessages,
            maxTokens: prepared.maxTokens,
          })
          const routerPlan = buildRouterPlan({
            env: context.env,
            primaryConfig: provider,
            taskClass,
            estimatedTokens,
            hasImageAttachments,
            maxTokens: prepared.maxTokens,
          })
          let usedModel = routerPlan[0]?.model || provider.model
          let usedProvider = routerPlan[0]?.provider || 'nvidia'
          let routedBy = null
          let activeResumeDraft = body?.resumeDraft || null

          let rawContent = ''
          let rawReasoning = ''
          let usage = null
          let canvasDeltaBuffer = ''

          const flushCanvasDelta = () => {
            if (!canvasDeltaBuffer) return
            emit({ type: 'canvas_raw', delta: canvasDeltaBuffer })
            canvasDeltaBuffer = ''
          }

          const parser = createChatStreamParser({
            onThinking: (delta) => {
              if (!prepared.crisis) emit({ type: 'thinking', delta })
            },
            onReply: (delta) => {
              emit({ type: 'reply', delta })
            },
            onCanvasStart: () => {
              emit({ type: 'status', stage: 'canvas' })
            },
            onCanvasDelta: (chunk) => {
              canvasDeltaBuffer += chunk
              if (canvasDeltaBuffer.length >= 320) flushCanvasDelta()
            },
          })

          try {
            const opened = await openRoutedStream({
              plan: routerPlan,
              systemPrompt: prepared.systemPrompt,
              messages: prepared.modelMessages,
              temperature: prepared.temperature,
              maxTokens: prepared.maxTokens,
            })
            usedModel = opened.routedBy.model
            usedProvider = opened.routedBy.provider
            routedBy = { ...opened.routedBy, taskClass }

            const reader = opened.response.body.getReader()
            const decoder = new TextDecoder()
            let buffer = ''

            try {
              while (true) {
                const { value, done } = await reader.read()
                if (done) break
                buffer += decoder.decode(value, { stream: true })
                const lines = buffer.split('\n')
                buffer = lines.pop() || ''

                for (const rawLine of lines) {
                  const line = rawLine.trim()
                  if (!line || !line.startsWith('data:')) continue
                  const dataStr = line.slice(5).trim()
                  if (dataStr === '[DONE]') continue
                  let chunk
                  try {
                    chunk = JSON.parse(dataStr)
                  } catch {
                    continue
                  }
                  if (chunk?.usage) usage = chunk.usage
                  const delta = chunk?.choices?.[0]?.delta
                  if (!delta) continue
                  if (typeof delta.reasoning_content === 'string' && delta.reasoning_content) {
                    rawReasoning += delta.reasoning_content
                    parser.pushReasoning(delta.reasoning_content)
                  }
                  if (typeof delta.content === 'string' && delta.content) {
                    rawContent += delta.content
                    parser.pushContent(delta.content)
                  }
                }
              }
            } finally {
              opened.clearTimer()
            }
            parser.flush()
            flushCanvasDelta()
          } catch (streamErr) {
            flushCanvasDelta()
            console.warn('CF routed stream interrupted:', streamErr?.message || streamErr)

            const partialDraft = extractPartialCanvasDraft(
              activeResumeDraft?.rawPrefix
                ? stitchCanvasContinuation(activeResumeDraft.rawPrefix, rawContent)
                : rawContent
            )

            if (partialDraft && !partialDraft.closed) {
              activeResumeDraft = { kind: partialDraft.kind, rawPrefix: partialDraft.rawPrefix }
              const { prepared: resumePrepared } = await prepareTurn(activeResumeDraft)
              const contOut = await executeRoutedCompletion({
                plan: routerPlan,
                systemPrompt: resumePrepared.systemPrompt,
                messages: resumePrepared.modelMessages,
                temperature: resumePrepared.temperature,
                maxTokens: resumePrepared.maxTokens,
                timeoutMs: 65000,
              }).catch(() => null)
              if (contOut?.content) {
                rawContent = stitchCanvasContinuation(activeResumeDraft.rawPrefix, contOut.content)
                rawReasoning = [rawReasoning, contOut.reasoning].filter(Boolean).join('\n\n')
                usage = contOut.usage ?? usage
                usedModel = contOut.routedBy.model
                usedProvider = contOut.routedBy.provider
                routedBy = { ...contOut.routedBy, taskClass }
              }
            } else if (rawContent.trim().length < 40) {
              rawContent = ''
              rawReasoning = ''
              const fbOut = await executeRoutedCompletion({
                plan: routerPlan,
                systemPrompt: prepared.systemPrompt,
                messages: prepared.modelMessages,
                temperature: prepared.temperature,
                maxTokens: prepared.maxTokens,
                timeoutMs: 65000,
              }).catch(() => null)
              if (fbOut?.content) {
                rawContent = fbOut.content
                rawReasoning = fbOut.reasoning
                usage = fbOut.usage ?? null
                usedModel = fbOut.routedBy.model
                usedProvider = fbOut.routedBy.provider
                routedBy = { ...fbOut.routedBy, taskClass }
              }
            }
          }

          const combinedRawContent =
            activeResumeDraft?.rawPrefix && !/<canvas\b/i.test(rawContent)
              ? stitchCanvasContinuation(activeResumeDraft.rawPrefix, rawContent)
              : rawContent

          const { reply: cleanedReply, thinking } = extractThinkingAndReply(
            combinedRawContent,
            prepared.severe,
            rawReasoning
          )
          const { reply: afterCanvasReply, artifact: rawArtifact } = extractCanvasArtifact(cleanedReply)
          const enrichedCanvas = !prepared.crisis
            ? enrichCanvasWithBrowserMedia(rawArtifact, browserContext)
            : null
          const artifact = !prepared.crisis ? enrichedCanvas || liveBrowserArtifact : null
          const { reply, openuiAst } =
            !prepared.crisis && !artifact
              ? extractOpenUiBlock(afterCanvasReply)
              : { reply: afterCanvasReply, openuiAst: null }

          const finalReply =
            reply ||
            (openuiAst ? 'Put this together visually for you below.' : '') ||
            (body?.resumeDraft?.partialReply || '')
          if (!finalReply && !artifact && !openuiAst) {
            clearInterval(heartbeatTimer)
            emit({ type: 'error', error: 'AI response unavailable' })
            controller.close()
            return
          }

          const safeThinking = prepared.crisis ? '' : thinking
          const lastUserMsg = [...prepared.messages].reverse().find((m) => m.role === 'user')
          await safePromise(
            syncChatTurn(context.env, {
              ownerId,
              sessionId: body.sessionId,
              title: body.sessionTitle,
              userMessage: lastUserMsg
                ? {
                    id: body.lastUserMessageId,
                    content: lastUserMsg.content,
                    at: Date.now(),
                    crisis: prepared.crisis,
                  }
                : null,
              assistantMessage: {
                content: finalReply,
                at: Date.now() + 1,
                options: prepared.crisis ? [] : prediction.options,
                inviteGame: prepared.crisis ? 'none' : prediction.inviteGame,
                inviteBreathing: prepared.crisis ? false : prediction.inviteBreathing,
                artifact: prepared.crisis ? null : artifact,
                thinking: safeThinking || undefined,
              },
              prediction,
            }),
            false,
            'syncChatTurn'
          )

          clearInterval(heartbeatTimer)
          emit({
            type: 'done',
            reply: finalReply,
            thinking: safeThinking || undefined,
            artifact: prepared.crisis ? null : artifact,
            openui: prepared.crisis ? null : openuiAst,
            mood: prediction.mood,
            angerScore: prediction.angerScore,
            approach: prediction.approach,
            options: prepared.crisis ? [] : prediction.options,
            inviteGame: prepared.crisis ? 'none' : prediction.inviteGame,
            inviteBreathing: prepared.crisis ? false : prediction.inviteBreathing,
            memories: latestMemories,
            searchSources: prepared.crisis
              ? []
              : [
                  ...searchData.results.map((r) => ({ title: r.title, url: r.url })),
                  ...(browserContext.pages || []).map((p) => ({ title: p.title, url: p.url })),
                ].slice(0, 6),
            groundedImagesCount: prepared.crisis ? 0 : (browserContext.images || []).length,
            economizer: prepared.economizerStats,
            predictor: prediction.source,
            provider: usedProvider,
            model: usedModel,
            routedBy: routedBy || undefined,
            usage,
          })
          controller.close()
        } catch (err) {
          clearInterval(heartbeatTimer)
          console.error('Stream chat error:', err?.message || err)
          emit({ type: 'error', error: 'AI response unavailable' })
          controller.close()
        }
      },
    })

    return new Response(streamBody, {
      status: 200,
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      },
    })
  } catch (err) {
    console.error('Chat error:', err.message)
    return json({ error: 'AI response unavailable' }, 500)
  }
}

function json(payload, status) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

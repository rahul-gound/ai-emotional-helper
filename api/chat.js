import OpenAI from 'openai'
import {
  createChatStreamParser,
  enrichCanvasWithBrowserMedia,
  extractCanvasArtifact,
  extractPartialCanvasDraft,
  extractThinkingAndReply,
  prepareChatPayload,
  resolveChatProviderConfig,
  stitchCanvasContinuation,
} from '../shared/companion.js'
import { extractOpenUiBlock } from '../shared/openui.js'
import { detectBrowserIntent, extractUrlsFromTurn, resolvePluginPrefs } from '../shared/plugins.js'
import { runBrowserReaderAgent, runInteractiveBrowserSession } from '../shared/browserAgent.js'
import {
  extractStudentMemories,
  heuristicPredictState,
  predictStudentState,
} from '../shared/clef.js'
import { detectCrisisFromTurn } from '../shared/safety.js'
import { searchWeb } from '../shared/search.js'
import {
  buildRouterPlan,
  classifyChatTask,
  estimateRequestTokens,
  executeRoutedCompletion,
  getGroqConfig,
  openRoutedStream,
} from '../shared/groqRouter.js'
import { isAuthConfigured, readAuthUserFromCookieHeader } from '../shared/auth.js'
import {
  getMemoriesForOwner,
  getRecentCrossChatContext,
  isTursoConfigured,
  ownerKeyFor,
  syncChatTurn,
  upsertMemoriesForOwner,
} from '../shared/db.js'

function writeSse(res, payload) {
  res.write(`data: ${JSON.stringify(payload)}\n\n`)
}

async function safePromise(promise, fallbackValue, label) {
  try {
    return await promise
  } catch (err) {
    console.warn(`Non-fatal ${label} error:`, err?.message || err)
    return fallbackValue
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return res.status(405).json({ error: 'Method not allowed' })
  }

  let heartbeatTimer = null

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body
    const rawMessages = Array.isArray(body?.messages) ? body.messages : []
    if (!rawMessages.length) {
      return res.status(400).json({ error: 'Invalid messages' })
    }

    const { apiKey } = resolveChatProviderConfig(process.env)
    const groqCfg = getGroqConfig(process.env)
    if (!apiKey && !groqCfg.apiKey) {
      console.error('Missing GROQ_API_KEY / NVIDIA_API_KEY / AI_API_KEY environment variable')
      return res.status(500).json({ error: 'AI API key is not configured on the server.' })
    }

    const authUser = await safePromise(
      readAuthUserFromCookieHeader(req.headers?.cookie || '', process.env),
      null,
      'auth'
    )
    if (!authUser && isAuthConfigured(process.env) && isTursoConfigured(process.env)) {
      return res.status(401).json({ error: 'Please log in or create an account to chat with Ocita.' })
    }
    const ownerId = ownerKeyFor({ userId: authUser?.id, deviceId: body.deviceId })

    const wantsStream = body?.stream === true
    if (wantsStream) {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      })
      res.flushHeaders?.()
      writeSse(res, { type: 'status', stage: 'thinking' })
      heartbeatTimer = setInterval(() => {
        try {
          res.write(': ping\n\n')
        } catch {
          clearInterval(heartbeatTimer)
        }
      }, 10000)
    }

    const clefMessages =
      Array.isArray(body?.attachments) && body.attachments.length > 0
        ? rawMessages.map((m, idx) =>
            idx === rawMessages.length - 1 && m?.role === 'user'
              ? { ...m, attachments: body.attachments }
              : m
          )
        : rawMessages

    const [existingMemories, crossChatContext, prediction] = await Promise.all([
      safePromise(getMemoriesForOwner(process.env, ownerId), [], 'getMemories'),
      safePromise(
        getRecentCrossChatContext(process.env, ownerId, body.sessionId),
        [],
        'crossChatContext'
      ),
      safePromise(
        predictStudentState({ messages: clefMessages, env: process.env }),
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
            searchWeb({ query: prediction.searchQuery, env: process.env }),
            { results: [], provider: 'none', query: '' },
            'searchWeb'
          )
        : Promise.resolve({ results: [], provider: 'none', query: '' }),
      !skipMemoryExtract
        ? safePromise(
            extractStudentMemories({
              messages: clefMessages,
              existingMemories,
              env: process.env,
            }),
            [],
            'extractMemories'
          )
        : Promise.resolve([]),
    ])

    let liveBrowserArtifact = null
    let browserContext = { enabled: false, pages: [], images: [], providers: [] }

    if (wantLiveBrowser) {
      if (wantsStream) writeSse(res, { type: 'status', stage: 'browser' })
      liveBrowserArtifact = await safePromise(
        runInteractiveBrowserSession({
          messages: clefMessages,
          url: turnUrls[0] || '',
          sessionId: typeof body.sessionId === 'string' && body.sessionId ? body.sessionId : 'default',
          env: process.env,
          onStep: (snap) => {
            if (wantsStream && snap) writeSse(res, { type: 'browser_step', artifact: snap })
          },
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
          env: process.env,
          plugins: pluginPrefs,
          crisis: isCrisisPre,
        }),
        { enabled: false, pages: [], images: [], providers: [] },
        'browserReaderAgent'
      )
    }

    if (extractedMemories.length && ownerId) {
      await safePromise(
        upsertMemoriesForOwner(process.env, ownerId, extractedMemories),
        false,
        'upsertMemories'
      )
    }

    const latestMemories =
      extractedMemories.length && ownerId
        ? await safePromise(getMemoriesForOwner(process.env, ownerId), existingMemories, 'reloadMemories')
        : existingMemories

    const prepared = prepareChatPayload(body, prediction, {
      userName: authUser?.name,
      memories: latestMemories,
      crossChatContext,
      searchResults: searchData.results,
      searchQuery: searchData.query,
      browserContext,
    })
    if (prepared.error) {
      if (heartbeatTimer) clearInterval(heartbeatTimer)
      if (wantsStream) {
        writeSse(res, { type: 'error', error: prepared.error })
        return res.end()
      }
      return res.status(400).json({ error: prepared.error })
    }

    const hasImageAttachments =
      Array.isArray(body?.attachments) && body.attachments.some((a) => a?.kind === 'image')
    const preferFast =
      !hasImageAttachments && prepared.wantCanvas === 'none' && !prepared.crisis
    const provider = resolveChatProviderConfig(process.env, { preferFast })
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
      env: process.env,
      primaryConfig: provider,
      taskClass,
      estimatedTokens,
      hasImageAttachments,
      maxTokens: prepared.maxTokens,
    })

    let rawContent = ''
    let rawReasoning = ''
    let usage = null
    let usedModel = routerPlan[0]?.model || provider.model
    let usedProvider = routerPlan[0]?.provider || 'nvidia'
    let routedBy = null
    let activeResumeDraft = body?.resumeDraft || null

    const runRoutedNonStream = async (systemPromptOverride, overrideMaxTokens) => {
      const targetMax = overrideMaxTokens || prepared.maxTokens
      const plan = routerPlan.length > 0
        ? routerPlan
        : [{ provider: 'nvidia', baseUrl: provider.baseUrl, apiKey: provider.apiKey, model: provider.model, maxTokensCap: targetMax }]
      const out = await executeRoutedCompletion({
        plan,
        systemPrompt: systemPromptOverride || prepared.systemPrompt,
        messages: prepared.modelMessages,
        temperature: prepared.temperature,
        maxTokens: targetMax,
      })
      usage = out.usage ?? usage
      usedModel = out.routedBy.model
      usedProvider = out.routedBy.provider
      routedBy = { ...out.routedBy, taskClass }
      return { content: out.content, reasoning: out.reasoning }
    }

    if (wantsStream) {
      let canvasDeltaBuffer = ''
      const flushCanvasDelta = () => {
        if (!canvasDeltaBuffer) return
        writeSse(res, { type: 'canvas_raw', delta: canvasDeltaBuffer })
        canvasDeltaBuffer = ''
      }

      const parser = createChatStreamParser({
        onThinking: (delta) => {
          if (!prepared.crisis) writeSse(res, { type: 'thinking', delta })
        },
        onReply: (delta) => {
          writeSse(res, { type: 'reply', delta })
        },
        onCanvasStart: () => {
          writeSse(res, { type: 'status', stage: 'canvas' })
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
        console.warn('Primary routed stream interrupted:', streamErr?.message || streamErr)

        // Preserve any partial canvas/code produced before drop so retry continues instead of rewriting from zero
        const partialDraft = extractPartialCanvasDraft(
          activeResumeDraft?.rawPrefix
            ? stitchCanvasContinuation(activeResumeDraft.rawPrefix, rawContent)
            : rawContent
        )

        if (partialDraft && !partialDraft.closed) {
          activeResumeDraft = { kind: partialDraft.kind, rawPrefix: partialDraft.rawPrefix }
          const resumePrepared = prepareChatPayload(
            { ...body, resumeDraft: activeResumeDraft },
            prediction,
            {
              userName: authUser?.name,
              memories: latestMemories,
              crossChatContext,
              searchResults: searchData.results,
              searchQuery: searchData.query,
              browserContext,
            }
          )
          const cont = await runRoutedNonStream(resumePrepared.systemPrompt, resumePrepared.maxTokens).catch(
            () => null
          )
          if (cont?.content) {
            rawContent = stitchCanvasContinuation(activeResumeDraft.rawPrefix, cont.content)
            rawReasoning = [rawReasoning, cont.reasoning].filter(Boolean).join('\n\n')
          }
        } else if (rawContent.trim().length < 40) {
          const fallback = await runRoutedNonStream().catch(() => null)
          if (fallback?.content) {
            rawContent = fallback.content
            rawReasoning = [rawReasoning, fallback.reasoning].filter(Boolean).join('\n\n')
          }
        }
      }
    } else {
      const result = await runRoutedNonStream()
      rawContent = result.content
      rawReasoning = result.reasoning
    }

    const combinedRawContent = activeResumeDraft?.rawPrefix && !/<canvas\b/i.test(rawContent)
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
      if (heartbeatTimer) clearInterval(heartbeatTimer)
      if (wantsStream) {
        writeSse(res, { type: 'error', error: 'Empty reply' })
        return res.end()
      }
      return res.status(502).json({ error: 'Empty reply' })
    }

    const safeThinking = prepared.crisis ? '' : thinking
    const lastUserMsg = [...prepared.messages].reverse().find((m) => m.role === 'user')

    await safePromise(
      syncChatTurn(process.env, {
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

    const payload = {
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
    }

    if (heartbeatTimer) clearInterval(heartbeatTimer)
    if (wantsStream) {
      writeSse(res, { type: 'done', ...payload })
      return res.end()
    }
    return res.status(200).json(payload)
  } catch (err) {
    if (heartbeatTimer) clearInterval(heartbeatTimer)
    console.error('AI chat error:', err?.status || '', err?.message || err)
    if (res.headersSent) {
      try {
        writeSse(res, { type: 'error', error: 'AI response unavailable' })
        return res.end()
      } catch {
        return
      }
    }
    return res.status(502).json({ error: 'AI response unavailable' })
  }
}

/**
 * Groq AI Smart Multi-Model Router & Rate Limit Header Quota Tracker.
 *
 * Routes chat requests by task complexity (`easy`, `hard`, `canvas`, `crisis`) across
 * the configured Groq Free Plan models, parses Groq's `x-ratelimit-*` and `retry-after`
 * headers into live cooldown state, and automatically falls back across remaining
 * Groq quota and then to the configured primary AI provider (NVIDIA / custom OpenAI-compatible).
 */

export const GROQ_BASE_URL = 'https://api.groq.com/openai/v1'

export const GROQ_MODEL_CATALOG = [
  // Primary chat / reasoning / canvas models
  {
    id: 'openai/gpt-oss-120b',
    role: 'chat',
    tier: 'heavy',
    rpm: 10,
    rpd: 100,
    tpm: 8000,
    tpd: 200000,
    ash: null,
    asd: null,
  },
  {
    id: 'qwen/qwen3.8-27b',
    role: 'chat',
    tier: 'medium',
    rpm: 10,
    rpd: 100,
    tpm: 8000,
    tpd: 200000,
    ash: null,
    asd: null,
  },
  {
    id: 'openai/gpt-oss-20b',
    role: 'chat',
    tier: 'light',
    rpm: 10,
    rpd: 100,
    tpm: 8000,
    tpd: 200000,
    ash: null,
    asd: null,
  },
  // Safety & prompt-guard models (never used as general companion reply models)
  {
    id: 'openai/gpt-oss-safeguard-20b',
    role: 'safeguard',
    tier: 'safety',
    rpm: 3,
    rpd: 100,
    tpm: 2000,
    tpd: 200000,
    ash: null,
    asd: null,
  },
  {
    id: 'meta-llama/llama-prompt-guard-2-86m',
    role: 'guard',
    tier: 'guard',
    rpm: 10,
    rpd: 100,
    tpm: 15000,
    tpd: 500000,
    ash: null,
    asd: null,
  },
  {
    id: 'meta-llama/llama-prompt-guard-2-22m',
    role: 'guard',
    tier: 'guard',
    rpm: 10,
    rpd: 100,
    tpm: 15000,
    tpd: 500000,
    ash: null,
    asd: null,
  },
  // Speech-to-text (STT) & text-to-speech (TTS) catalog entries
  {
    id: 'whisper-large-v3',
    role: 'stt',
    tier: 'audio',
    rpm: 10,
    rpd: 100,
    tpm: null,
    tpd: null,
    ash: 1800,
    asd: 7200,
  },
  {
    id: 'whisper-large-v3-turbo',
    role: 'stt',
    tier: 'audio',
    rpm: 10,
    rpd: 100,
    tpm: null,
    tpd: null,
    ash: 1800,
    asd: 7200,
  },
  {
    id: 'canopylabs/orpheus-v1-english',
    role: 'tts',
    tier: 'audio',
    rpm: 10,
    rpd: 100,
    tpm: 1200,
    tpd: 3600,
    ash: null,
    asd: null,
  },
  {
    id: 'canopylabs/orpheus-arabic-saudi',
    role: 'tts',
    tier: 'audio',
    rpm: 10,
    rpd: 100,
    tpm: 1200,
    tpd: 3600,
    ash: null,
    asd: null,
  },
]

const CATALOG_BY_ID = new Map(GROQ_MODEL_CATALOG.map((m) => [m.id, m]))

// Ordered model preference pools by task difficulty
const TASK_ROUTES = {
  easy: ['openai/gpt-oss-20b', 'qwen/qwen3.8-27b', 'openai/gpt-oss-120b'],
  hard: ['openai/gpt-oss-120b', 'qwen/qwen3.8-27b', 'openai/gpt-oss-20b'],
  canvas: ['openai/gpt-oss-120b', 'qwen/qwen3.8-27b', 'openai/gpt-oss-20b'],
  crisis: ['openai/gpt-oss-120b', 'qwen/qwen3.8-27b', 'openai/gpt-oss-20b'],
  safeguard: ['openai/gpt-oss-safeguard-20b'],
  guard: ['meta-llama/llama-prompt-guard-2-86m', 'meta-llama/llama-prompt-guard-2-22m'],
}

// Per-isolate live quota tracker (populated from Groq response headers & local counters)
const quotaState = new Map()

function getModelState(modelId) {
  let state = quotaState.get(modelId)
  if (!state) {
    const spec = CATALOG_BY_ID.get(modelId)
    state = {
      modelId,
      remainingRequests: spec?.rpd ?? null,
      remainingTokens: spec?.tpm ?? null,
      limitRequests: spec?.rpd ?? null,
      limitTokens: spec?.tpm ?? null,
      resetRequestsAt: 0,
      resetTokensAt: 0,
      cooldownUntil: 0,
      lastStatus: null,
      lastUpdatedAt: 0,
      recentRequests: [],
    }
    quotaState.set(modelId, state)
  }
  return state
}

export function resetGroqQuotaState() {
  quotaState.clear()
}

export function parseGroqDurationMs(raw) {
  if (raw === null || raw === undefined || raw === '') return 0
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.max(0, Math.round(raw * 1000))
  }
  const str = String(raw).trim().toLowerCase()
  if (!str) return 0
  if (/^\d+(?:\.\d+)?$/.test(str)) {
    return Math.max(0, Math.round(Number(str) * 1000))
  }
  let totalMs = 0
  const re = /(\d+(?:\.\d+)?)(ms|h|m|s)/g
  let matched = false
  for (const m of str.matchAll(re)) {
    matched = true
    const val = Number(m[1])
    const unit = m[2]
    if (!Number.isFinite(val)) continue
    if (unit === 'h') totalMs += val * 3600000
    else if (unit === 'm') totalMs += val * 60000
    else if (unit === 's') totalMs += val * 1000
    else if (unit === 'ms') totalMs += val
  }
  return matched ? Math.max(0, Math.round(totalMs)) : 0
}

function readHeader(headers, name) {
  if (!headers) return null
  if (typeof headers.get === 'function') {
    return headers.get(name) ?? headers.get(name.toLowerCase()) ?? null
  }
  const lower = name.toLowerCase()
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === lower) return headers[key]
  }
  return null
}

/**
 * Updates per-model quota & cooldown state from Groq HTTP response headers.
 */
export function recordGroqHeaders(modelId, headers, status = 200, now = Date.now()) {
  const state = getModelState(modelId)
  state.lastStatus = status
  state.lastUpdatedAt = now

  const remReqRaw = readHeader(headers, 'x-ratelimit-remaining-requests')
  const remTokRaw = readHeader(headers, 'x-ratelimit-remaining-tokens')
  const limReqRaw = readHeader(headers, 'x-ratelimit-limit-requests')
  const limTokRaw = readHeader(headers, 'x-ratelimit-limit-tokens')
  const resetReqMs = parseGroqDurationMs(readHeader(headers, 'x-ratelimit-reset-requests'))
  const resetTokMs = parseGroqDurationMs(readHeader(headers, 'x-ratelimit-reset-tokens'))
  const retryAfterMs = parseGroqDurationMs(readHeader(headers, 'retry-after'))

  if (remReqRaw !== null && remReqRaw !== '' && Number.isFinite(Number(remReqRaw))) {
    state.remainingRequests = Math.max(0, Number(remReqRaw))
  }
  if (remTokRaw !== null && remTokRaw !== '' && Number.isFinite(Number(remTokRaw))) {
    state.remainingTokens = Math.max(0, Number(remTokRaw))
  }
  if (limReqRaw !== null && limReqRaw !== '' && Number.isFinite(Number(limReqRaw))) {
    state.limitRequests = Number(limReqRaw)
  }
  if (limTokRaw !== null && limTokRaw !== '' && Number.isFinite(Number(limTokRaw))) {
    state.limitTokens = Number(limTokRaw)
  }

  if (resetReqMs > 0) state.resetRequestsAt = now + resetReqMs
  if (resetTokMs > 0) state.resetTokensAt = now + resetTokMs

  if (status === 429) {
    const backoff = Math.max(retryAfterMs, resetTokMs, resetReqMs, 15000)
    state.cooldownUntil = now + Math.min(backoff, 60 * 60 * 1000)
  } else if (status >= 500) {
    state.cooldownUntil = now + 8000
  } else {
    if (state.remainingRequests === 0 && resetReqMs > 0) {
      state.cooldownUntil = Math.max(state.cooldownUntil, now + resetReqMs)
    }
    if (state.remainingTokens === 0 && resetTokMs > 0) {
      state.cooldownUntil = Math.max(state.cooldownUntil, now + resetTokMs)
    }
    state.recentRequests = state.recentRequests.filter((ts) => now - ts < 60000)
    state.recentRequests.push(now)
  }

  return state
}

export function isGroqModelAvailable(modelId, estimatedTokens = 400, now = Date.now()) {
  const spec = CATALOG_BY_ID.get(modelId)
  const state = getModelState(modelId)

  if (state.cooldownUntil > now) return false

  // Reset expired header windows automatically
  if (state.resetRequestsAt > 0 && now >= state.resetRequestsAt) {
    state.remainingRequests = spec?.rpd ?? null
    state.resetRequestsAt = 0
  }
  if (state.resetTokensAt > 0 && now >= state.resetTokensAt) {
    state.remainingTokens = spec?.tpm ?? null
    state.resetTokensAt = 0
  }

  if (state.remainingRequests !== null && state.remainingRequests <= 0) return false
  if (
    state.remainingTokens !== null &&
    estimatedTokens > 0 &&
    state.remainingTokens < Math.min(estimatedTokens, (spec?.tpm || 8000) * 0.9)
  ) {
    return false
  }

  // Local sliding 60s RPM guard
  if (spec?.rpm) {
    state.recentRequests = state.recentRequests.filter((ts) => now - ts < 60000)
    if (state.recentRequests.length >= spec.rpm) return false
  }

  return true
}

export function estimateRequestTokens({ systemPrompt = '', messages = [], maxTokens = 512 }) {
  let chars = String(systemPrompt || '').length
  for (const m of Array.isArray(messages) ? messages : []) {
    if (typeof m?.content === 'string') chars += m.content.length
    else if (Array.isArray(m?.content)) {
      for (const p of m.content) {
        if (p?.type === 'text' && typeof p.text === 'string') chars += p.text.length
        else if (p?.type === 'image_url') chars += 1600
      }
    }
  }
  const inputEst = Math.ceil(chars / 4)
  return inputEst + Math.min(Number(maxTokens) || 512, 2200)
}

export function getGroqConfig(env = {}) {
  const apiKey = (
    env.GROQ_API_KEY ||
    (typeof process !== 'undefined' ? process.env?.GROQ_API_KEY : '') ||
    ''
  ).trim()
  const baseUrl = (
    env.GROQ_BASE_URL ||
    (typeof process !== 'undefined' ? process.env?.GROQ_BASE_URL : '') ||
    GROQ_BASE_URL
  )
    .trim()
    .replace(/\/+$/, '')
  return { apiKey, baseUrl }
}

/**
 * Classifies a chat turn into `easy`, `hard`, `canvas`, or `crisis` for smart model routing.
 */
export function classifyChatTask({
  messages = [],
  wantCanvas = 'none',
  crisis = false,
  shouldChallenge = false,
  hasSearchResults = false,
  hasAttachments = false,
  hasBrowserContext = false,
} = {}) {
  if (crisis) return 'crisis'
  if (wantCanvas && wantCanvas !== 'none') return 'canvas'

  const lastUser = [...(Array.isArray(messages) ? messages : [])]
    .reverse()
    .find((m) => m?.role === 'user')
  const text =
    typeof lastUser?.content === 'string'
      ? lastUser.content
      : Array.isArray(lastUser?.content)
        ? lastUser.content
            .filter((p) => p?.type === 'text')
            .map((p) => p.text)
            .join(' ')
        : ''

  const complexRe =
    /\b(explain|prove|derive|debug|architect|design|compare|analy[sz]e|algorithm|calculus|theorem|code|program|sql|typescript|react|essay|strategy|roadmap|trade-?offs?|why does|how does)\b/i

  if (
    shouldChallenge ||
    hasSearchResults ||
    hasAttachments ||
    hasBrowserContext ||
    text.length >= 280 ||
    complexRe.test(text)
  ) {
    return 'hard'
  }
  return 'easy'
}

/**
 * Builds the ordered execution plan across Groq free-tier models (skipping vision turns
 * because these Groq text models don't accept image_url payloads) and optional primary fallback.
 */
export function buildRouterPlan({
  env = {},
  primaryConfig = null,
  taskClass = 'easy',
  estimatedTokens = 400,
  hasImageAttachments = false,
  maxTokens = 560,
  now = Date.now(),
}) {
  const groq = getGroqConfig(env)
  const candidates = []

  // Vision image attachments and very large output budgets (>7500 tokens) prefer primary VL provider first
  const groqCanHandlePayload =
    Boolean(groq.apiKey) && !hasImageAttachments && Number(maxTokens) <= 7500

  if (groqCanHandlePayload) {
    const order = TASK_ROUTES[taskClass] || TASK_ROUTES.easy
    const healthy = []
    const cooling = []
    for (const modelId of order) {
      const spec = CATALOG_BY_ID.get(modelId)
      // Respect each model's TPM ceiling softly: if input alone exceeds TPM, skip it
      const cappedTarget = spec?.tpm ? Math.min(estimatedTokens, spec.tpm) : estimatedTokens
      const entry = {
        provider: 'groq',
        baseUrl: groq.baseUrl,
        apiKey: groq.apiKey,
        model: modelId,
        maxTokensCap: spec?.tpm ? Math.min(Number(maxTokens) || 560, Math.max(512, spec.tpm - 1500)) : Number(maxTokens) || 560,
        tier: spec?.tier || 'medium',
      }
      if (isGroqModelAvailable(modelId, cappedTarget, now)) healthy.push(entry)
      else cooling.push(entry)
    }
    // Prefer healthy models first; keep cooling models only if nothing else exists
    candidates.push(...healthy)
    if (candidates.length === 0 && !primaryConfig?.apiKey) {
      candidates.push(...cooling)
    }
  }

  if (primaryConfig?.apiKey) {
    candidates.push({
      provider: primaryConfig.baseUrl?.includes('nvidia') ? 'nvidia' : 'primary',
      baseUrl: primaryConfig.baseUrl,
      apiKey: primaryConfig.apiKey,
      model: primaryConfig.model,
      maxTokensCap: Number(maxTokens) || 560,
      tier: 'primary',
    })
  }

  // If image attachment forced primary first but Groq is also configured, only append Groq when no images
  if (!groqCanHandlePayload && groq.apiKey && !hasImageAttachments && !primaryConfig?.apiKey) {
    const order = TASK_ROUTES[taskClass] || TASK_ROUTES.easy
    for (const modelId of order) {
      candidates.push({
        provider: 'groq',
        baseUrl: groq.baseUrl,
        apiKey: groq.apiKey,
        model: modelId,
        maxTokensCap: Number(maxTokens) || 560,
        tier: CATALOG_BY_ID.get(modelId)?.tier || 'medium',
      })
    }
  }

  return candidates
}

/**
 * Performs a non-streaming routed chat completion using raw `fetch` so we can read exact
 * Groq rate-limit response headers and fall back immediately on 429 / 5xx / network errors.
 */
export async function executeRoutedCompletion({
  plan,
  systemPrompt,
  messages,
  temperature = 0.65,
  maxTokens = 560,
  timeoutMs = 85000,
  fetchImpl = fetch,
}) {
  const attempts = []
  let lastError = null

  for (let i = 0; i < plan.length; i++) {
    const target = plan[i]
    const cappedMaxTokens = Math.min(Number(maxTokens) || 560, target.maxTokensCap || Number(maxTokens) || 560)
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)

    try {
      const res = await fetchImpl(`${target.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${target.apiKey}`,
        },
        body: JSON.stringify({
          model: target.model,
          temperature,
          max_tokens: cappedMaxTokens,
          stream: false,
          messages: [{ role: 'system', content: systemPrompt }, ...messages],
        }),
        signal: controller.signal,
      })

      if (target.provider === 'groq') {
        recordGroqHeaders(target.model, res.headers, res.status)
      }

      if (!res.ok) {
        const errText = await res.text().catch(() => '')
        attempts.push({ provider: target.provider, model: target.model, status: res.status })
        lastError = new Error(`${target.provider}:${target.model} HTTP ${res.status} ${errText.slice(0, 120)}`)
        continue
      }

      const data = await res.json()
      const msg = data?.choices?.[0]?.message
      attempts.push({ provider: target.provider, model: target.model, status: 200 })
      const state = target.provider === 'groq' ? getModelState(target.model) : null

      return {
        content: msg?.content || '',
        reasoning: typeof msg?.reasoning_content === 'string' ? msg.reasoning_content : '',
        usage: data?.usage ?? null,
        routedBy: {
          provider: target.provider,
          model: target.model,
          fallbackUsed: i > 0,
          attempts,
          quotaRemaining: state
            ? {
                requests: state.remainingRequests,
                tokens: state.remainingTokens,
              }
            : null,
        },
      }
    } catch (err) {
      if (target.provider === 'groq') {
        recordGroqHeaders(target.model, null, 503)
      }
      attempts.push({ provider: target.provider, model: target.model, status: 'error' })
      lastError = err
    } finally {
      clearTimeout(timer)
    }
  }

  throw lastError || new Error('All configured AI models failed or are rate-limited')
}

/**
 * Opens an SSE streaming response from the first healthy model in `plan`,
 * updating Groq rate-limit headers immediately and transparently falling back
 * to the next model on 429 / 5xx before any bytes are sent to the client.
 */
export async function openRoutedStream({
  plan,
  systemPrompt,
  messages,
  temperature = 0.65,
  maxTokens = 560,
  timeoutMs = 85000,
  fetchImpl = fetch,
}) {
  const attempts = []
  let lastError = null

  for (let i = 0; i < plan.length; i++) {
    const target = plan[i]
    const cappedMaxTokens = Math.min(Number(maxTokens) || 560, target.maxTokensCap || Number(maxTokens) || 560)
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)

    try {
      const res = await fetchImpl(`${target.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${target.apiKey}`,
        },
        body: JSON.stringify({
          model: target.model,
          temperature,
          max_tokens: cappedMaxTokens,
          stream: true,
          messages: [{ role: 'system', content: systemPrompt }, ...messages],
        }),
        signal: controller.signal,
      })

      if (target.provider === 'groq') {
        recordGroqHeaders(target.model, res.headers, res.status)
      }

      if (!res.ok || !res.body) {
        const errText = await res.text().catch(() => '')
        clearTimeout(timer)
        attempts.push({ provider: target.provider, model: target.model, status: res.status })
        lastError = new Error(`${target.provider}:${target.model} HTTP ${res.status} ${errText.slice(0, 120)}`)
        continue
      }

      attempts.push({ provider: target.provider, model: target.model, status: 200 })
      const state = target.provider === 'groq' ? getModelState(target.model) : null
      return {
        response: res,
        clearTimer: () => clearTimeout(timer),
        routedBy: {
          provider: target.provider,
          model: target.model,
          fallbackUsed: i > 0,
          attempts,
          quotaRemaining: state
            ? {
                requests: state.remainingRequests,
                tokens: state.remainingTokens,
              }
            : null,
        },
      }
    } catch (err) {
      clearTimeout(timer)
      if (target.provider === 'groq') {
        recordGroqHeaders(target.model, null, 503)
      }
      attempts.push({ provider: target.provider, model: target.model, status: 'error' })
      lastError = err
    }
  }

  throw lastError || new Error('All configured AI models failed or are rate-limited')
}

/**
 * Optional fast prompt-injection screening using Groq Llama Prompt Guard 2 (86M -> 22M).
 */
export async function screenPromptWithGroqGuard({ text, env = {}, timeoutMs = 1500, fetchImpl = fetch }) {
  const groq = getGroqConfig(env)
  if (!groq.apiKey || !text || String(text).trim().length < 6) {
    return { safe: true, checked: false, model: null }
  }
  const order = TASK_ROUTES.guard
  for (const model of order) {
    if (!isGroqModelAvailable(model, Math.ceil(String(text).length / 4) + 32)) continue
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const res = await fetchImpl(`${groq.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${groq.apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages: [{ role: 'user', content: String(text).slice(0, 1200) }],
          max_tokens: 16,
          temperature: 0,
        }),
        signal: controller.signal,
      })
      recordGroqHeaders(model, res.headers, res.status)
      if (!res.ok) continue
      const data = await res.json().catch(() => null)
      const out = String(data?.choices?.[0]?.message?.content || '').trim().toLowerCase()
      const unsafe = /malicious|injection|unsafe|jailbreak/.test(out)
      return { safe: !unsafe, checked: true, model, label: out }
    } catch {
      continue
    } finally {
      clearTimeout(timer)
    }
  }
  return { safe: true, checked: false, model: null }
}

export function getGroqRouterStatus(now = Date.now()) {
  return GROQ_MODEL_CATALOG.map((spec) => {
    const state = getModelState(spec.id)
    return {
      id: spec.id,
      role: spec.role,
      tier: spec.tier,
      limits: { rpm: spec.rpm, rpd: spec.rpd, tpm: spec.tpm, tpd: spec.tpd, ash: spec.ash, asd: spec.asd },
      remainingRequests: state.remainingRequests,
      remainingTokens: state.remainingTokens,
      available: spec.role === 'chat' ? isGroqModelAvailable(spec.id, 400, now) : state.cooldownUntil <= now,
      cooldownMs: Math.max(0, state.cooldownUntil - now),
      lastStatus: state.lastStatus,
    }
  })
}

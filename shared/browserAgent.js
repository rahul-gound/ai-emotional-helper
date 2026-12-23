import {
  cleanSnippetText,
  isSafePublicUrl,
  normalizeImageResults,
  searchImages,
} from './search.js'
import { extractUrlsFromTurn } from './plugins.js'
import { callSystemOne } from './clef.js'

const READER_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'

const STRIP_BOILERPLATE_RE =
  /<(script|style|noscript|svg|iframe|nav|footer|aside|header)[^>]*>[\s\S]*?<\/\1>/gi

function decodeEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
}

function resolvePageUrl(baseUrl, candidate) {
  const cleaned = decodeEntities(String(candidate || '').trim())
  if (!cleaned || /^data:/i.test(cleaned) || /^javascript:/i.test(cleaned)) return ''
  try {
    const abs = new URL(cleaned, baseUrl).toString()
    // Unwrap Next.js image proxy into original high-res asset if pointing to same site
    const u = new URL(abs)
    if (u.pathname.endsWith('/_next/image') && u.searchParams.get('url')) {
      const inner = u.searchParams.get('url')
      const resolvedInner = new URL(inner, u.origin).toString()
      const safeInner = isSafePublicUrl(resolvedInner)
      if (safeInner) return safeInner
    }
    return isSafePublicUrl(abs)
  } catch {
    return ''
  }
}

function extractMetaTag(html, attrName, attrVal) {
  const re = new RegExp(
    `<meta[^>]+${attrName}=["']${attrVal}["'][^>]+content=["']([^"']+)["'][^>]*>|<meta[^>]+content=["']([^"']+)["'][^>]+${attrName}=["']${attrVal}["'][^>]*>`,
    'i'
  )
  const m = html.match(re)
  return decodeEntities((m?.[1] || m?.[2] || '').trim())
}

function extractPageImages(html, pageUrl, pageTitle) {
  const found = []
  let domain = ''
  try {
    domain = new URL(pageUrl).hostname.replace(/^www\./, '')
  } catch {
    domain = ''
  }

  const ogImg = resolvePageUrl(pageUrl, extractMetaTag(html, 'property', 'og:image'))
  if (ogImg) {
    found.push({
      url: ogImg,
      title: pageTitle || `${domain} preview`,
      source: domain,
      kind: 'photo',
      provider: 'page_og',
    })
  }

  const twImg = resolvePageUrl(
    pageUrl,
    extractMetaTag(html, 'name', 'twitter:image') || extractMetaTag(html, 'property', 'twitter:image')
  )
  if (twImg && twImg !== ogImg) {
    found.push({
      url: twImg,
      title: pageTitle || `${domain} featured image`,
      source: domain,
      kind: 'photo',
      provider: 'page_og',
    })
  }

  // Extract inline images, prioritizing logos & meaningful alt text
  for (const match of html.matchAll(/<img\b([^>]+)>/gi)) {
    const attrs = match[1]
    const src = attrs.match(/\bsrc=["']([^"']+)["']/i)?.[1]
    const alt = decodeEntities(attrs.match(/\balt=["']([^"']*)["']/i)?.[1] || '')
    const abs = resolvePageUrl(pageUrl, src)
    if (!abs) continue
    if (/logo|brand|mark|flag|emblem|wordmark/i.test(`${abs} ${alt} ${attrs}`)) {
      found.unshift({
        url: abs,
        title: cleanSnippetText(alt || `${domain} logo`, 80),
        source: domain,
        kind: 'logo',
        provider: 'page_img',
      })
    } else if (/avatar|founder|team|portrait|speaker/i.test(`${abs} ${alt} ${attrs}`)) {
      found.push({
        url: abs,
        title: cleanSnippetText(alt || `${domain} portrait`, 80),
        source: domain,
        kind: 'portrait',
        provider: 'page_img',
      })
    } else if (!/\b(pixel|spacer|tracking|icon-16|badge-small)\b/i.test(abs)) {
      found.push({
        url: abs,
        title: cleanSnippetText(alt || pageTitle || domain, 80),
        source: domain,
        kind: 'photo',
        provider: 'page_img',
      })
    }
    if (found.length >= 10) break
  }

  // Apple touch / high-res icon fallback
  const touchIcon = html.match(
    /<link[^>]+rel=["'][^"']*apple-touch-icon[^"']*["'][^>]+href=["']([^"']+)["']/i
  )?.[1]
  const absIcon = resolvePageUrl(pageUrl, touchIcon)
  if (absIcon) {
    found.push({
      url: absIcon,
      title: `${domain} icon`,
      source: domain,
      kind: 'logo',
      provider: 'page_icon',
    })
  }

  return normalizeImageResults(found, 6)
}

function extractReadableText(html) {
  const mainBlock =
    html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i)?.[1] ||
    html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ||
    html

  const stripped = mainBlock.replace(STRIP_BOILERPLATE_RE, ' ')
  const paragraphs = []
  for (const m of stripped.matchAll(/<(h1|h2|h3|p|li)\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
    const clean = cleanSnippetText(decodeEntities(m[2]), 260)
    if (clean.length >= 24) paragraphs.push(clean)
    if (paragraphs.join(' ').length >= 1350) break
  }

  if (paragraphs.length > 0) {
    return paragraphs.join(' ').slice(0, 1400)
  }
  return cleanSnippetText(decodeEntities(stripped), 1200)
}

function extractFaviconUrl(html, pageUrl) {
  const iconHref =
    html.match(/<link[^>]+rel=["'][^"']*apple-touch-icon[^"']*["'][^>]+href=["']([^"']+)["']/i)?.[1] ||
    html.match(/<link[^>]+rel=["'][^"']*icon[^"']*["'][^>]+href=["']([^"']+)["']/i)?.[1]
  const abs = resolvePageUrl(pageUrl, iconHref)
  if (abs) return abs
  try {
    const host = new URL(pageUrl).hostname
    return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=128`
  } catch {
    return ''
  }
}

function extractInteractiveElements(html, pageUrl) {
  const out = []
  const seen = new Set()
  for (const m of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const attrs = m[1]
    const href = attrs.match(/\bhref=["']([^"']+)["']/i)?.[1]
    const abs = resolvePageUrl(pageUrl, href)
    const label = cleanSnippetText(decodeEntities(m[2]), 64)
    if (!abs || !label || label.length < 2 || seen.has(abs)) continue
    seen.add(abs)
    out.push({ tag: 'link', label, url: abs })
    if (out.length >= 12) break
  }
  for (const m of html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/gi)) {
    const label = cleanSnippetText(decodeEntities(m[2]), 64)
    if (!label || label.length < 2 || seen.has(`btn:${label}`)) continue
    seen.add(`btn:${label}`)
    out.push({ tag: 'button', label, url: pageUrl })
    if (out.length >= 16) break
  }
  return out.slice(0, 12)
}

function parseJinaMarkdownLinks(mdText, baseUrl) {
  const out = []
  const seen = new Set()
  for (const m of String(mdText || '').matchAll(/\[([^\]]{2,64})\]\((https?:\/\/[^)\s]+)\)/g)) {
    const label = cleanSnippetText(m[1], 64)
    const abs = isSafePublicUrl(m[2])
    if (!abs || !label || seen.has(abs) || /r\.jina\.ai/i.test(abs)) continue
    if (/\.(png|jpg|jpeg|webp|svg|ico|css|js)(\?|$)/i.test(abs)) continue
    seen.add(abs)
    out.push({ tag: 'link', label, url: abs })
    if (out.length >= 10) break
  }
  return out
}

async function fetchJinaSpaFallback(url, { timeoutMs = 4500 } = {}) {
  const safe = isSafePublicUrl(url)
  if (!safe) return null
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(`https://r.jina.ai/${safe}`, {
      method: 'GET',
      headers: { 'User-Agent': READER_UA, Accept: 'text/plain,text/markdown' },
      signal: controller.signal,
    })
    if (!res.ok) return null
    const raw = await res.text()
    const title = cleanSnippetText(raw.match(/^Title:\s*(.+)$/m)?.[1] || '', 120)
    const bodyRaw = raw.replace(/^[\s\S]*?Markdown Content:\s*/i, '')
    const cleanedText = cleanSnippetText(
      bodyRaw
        .replace(/!\[[^\]]*\]\([^)]+\)/g, ' ')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1'),
      1600
    )
    const elements = parseJinaMarkdownLinks(bodyRaw, safe)
    return { title, excerpt: cleanedText, elements }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

async function fetchCloudflareBrowserSnapshot(url, env = {}, { timeoutMs = 7000 } = {}) {
  const accountId = (env?.CLOUDFLARE_ACCOUNT_ID || (typeof process !== 'undefined' ? process.env?.CLOUDFLARE_ACCOUNT_ID : '') || '').trim()
  const token = (env?.CLOUDFLARE_API_TOKEN || (typeof process !== 'undefined' ? process.env?.CLOUDFLARE_API_TOKEN : '') || '').trim()
  if (!accountId || !token) return null

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/browser-rendering/snapshot`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          url,
          gotoOptions: { waitUntil: 'networkidle2', timeout: 5500 },
          screenshotOptions: { type: 'jpeg', quality: 75 },
          viewport: { width: 1280, height: 800 },
        }),
        signal: controller.signal,
      }
    )
    if (!res.ok) return null
    const data = await res.json().catch(() => null)
    const result = data?.result
    if (!result) return null
    return {
      html: typeof result.content === 'string' ? result.content.slice(0, 260_000) : '',
      screenshotDataUrl:
        typeof result.screenshot === 'string' && result.screenshot.length > 100
          ? `data:image/jpeg;base64,${result.screenshot}`
          : undefined,
    }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

export async function fetchAndReadWebPage(rawUrl, { timeoutMs = 4000, env = {} } = {}) {
  const url = isSafePublicUrl(rawUrl)
  if (!url) return null

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        'User-Agent': READER_UA,
        Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9',
      },
      redirect: 'follow',
      signal: controller.signal,
    }).catch(() => null)

    if (res && res.ok) {
      const finalUrl = isSafePublicUrl(res.url || url) || url
      const contentType = (res.headers.get('content-type') || '').toLowerCase()

      if (contentType.includes('text/plain') || contentType.includes('markdown')) {
        const rawText = await res.text()
        return {
          url: finalUrl,
          siteName: new URL(finalUrl).hostname.replace(/^www\./, ''),
          title: finalUrl,
          description: '',
          excerpt: cleanSnippetText(rawText, 1500),
          images: [],
          elements: [],
          faviconUrl: '',
        }
      }

      if (contentType.includes('text/html') || contentType.includes('application/xhtml+xml')) {
        const rawText = await res.text()
        let html = rawText.slice(0, 260_000)
        let screenshotDataUrl

        const rawTitle = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || ''
        const ogTitle = extractMetaTag(html, 'property', 'og:title')
        let title = cleanSnippetText(decodeEntities(ogTitle || rawTitle), 120) || finalUrl
        const siteName =
          cleanSnippetText(extractMetaTag(html, 'property', 'og:site_name'), 60) ||
          new URL(finalUrl).hostname.replace(/^www\./, '')
        const description = cleanSnippetText(
          extractMetaTag(html, 'property', 'og:description') ||
            extractMetaTag(html, 'name', 'description'),
          260
        )
        const faviconUrl = extractFaviconUrl(html, finalUrl)
        let excerpt = extractReadableText(html)
        let elements = extractInteractiveElements(html, finalUrl)
        const images = extractPageImages(html, finalUrl, title)

        // If site is a JS/React SPA (empty #root body), render via Cloudflare Browser Rendering or Jina Chrome Reader
        if (excerpt.length < 180) {
          const cfSnap = await fetchCloudflareBrowserSnapshot(finalUrl, env)
          if (cfSnap?.html) {
            html = cfSnap.html
            screenshotDataUrl = cfSnap.screenshotDataUrl
            const renderedText = extractReadableText(html)
            if (renderedText.length > excerpt.length) excerpt = renderedText
            const renderedEls = extractInteractiveElements(html, finalUrl)
            if (renderedEls.length > elements.length) elements = renderedEls
          }
          if (excerpt.length < 180) {
            const jina = await fetchJinaSpaFallback(finalUrl)
            if (jina?.excerpt && jina.excerpt.length > excerpt.length) {
              excerpt = jina.excerpt
              if (jina.title && (!title || title === finalUrl)) title = jina.title
              if (jina.elements?.length && elements.length < 3) elements = jina.elements
            }
          }
        }

        return {
          url: finalUrl,
          siteName,
          title,
          description,
          excerpt: excerpt || description,
          images,
          elements,
          faviconUrl,
          ...(screenshotDataUrl ? { screenshotDataUrl } : {}),
        }
      }
    }

    // Fallback if direct HTML fetch blocked or failed
    const jina = await fetchJinaSpaFallback(url)
    if (!jina) return null
    const host = new URL(url).hostname.replace(/^www\./, '')
    return {
      url,
      siteName: host,
      title: jina.title || host,
      description: '',
      excerpt: jina.excerpt,
      images: [],
      elements: jina.elements || [],
      faviconUrl: `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=128`,
    }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

const CANVAS_NOISE_RE =
  /\b(please|can you|could you|make|create|build|generate|code|program|render|animate|produce|write|design|explain|teach|show|visualize|using|real|google|images?|photos?|pictures?|logos?|icons?|programmatical|programmatic|explainer|animated|video|presentation|slides?|slide deck|deck|about|on|for|of|the|a|an|with|and|its|their)\b/gi

function extractProperEntities(text) {
  const cleaned = String(text || '').replace(/https?:\/\/\S+/g, ' ')
  const matches = cleaned.match(/\b([A-Z][a-zA-Z0-9.-]{1,}(?:\s+[A-Z][a-zA-Z0-9.-]{1,}){0,2})\b/g) || []
  const skip = new Set(['Make', 'Create', 'Build', 'Explain', 'Show', 'Write', 'Please', 'Video', 'Presentation', 'Slide', 'Slides', 'Canvas'])
  const out = []
  for (const m of matches) {
    const trimmed = m.trim()
    if (!trimmed || skip.has(trimmed)) continue
    if (!out.some((x) => x.toLowerCase() === trimmed.toLowerCase())) {
      out.push(trimmed)
    }
  }
  return out.slice(0, 4)
}

function cleanSubjectPhrase(raw) {
  return String(raw || '')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(CANVAS_NOISE_RE, ' ')
    .replace(/[^\w\s.-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 90)
}

/**
 * Splits a presentation/video prompt into multi-angle real image queries
 * (brand logo, featured people/portraits, core concept & event photography).
 */
export function deriveVisualImageQueries({ userText = '', searchQuery = '', wantCanvas = 'none' }) {
  const baseText = `${userText} ${searchQuery}`.trim()
  if (!baseText || wantCanvas === 'none') return []

  const entities = extractProperEntities(userText)
  const coreTopic = cleanSubjectPhrase(searchQuery || userText) || entities[0] || ''
  const primary = entities[0] || coreTopic
  if (!primary) return []

  const queries = []
  // 1. Logo / official brand mark for org/product/institution topics
  queries.push({ query: `${primary} logo`, kind: 'logo' })

  // 2. Named secondary people/subtopics explicitly mentioned (e.g. "Zach Latta")
  for (const ent of entities.slice(1, 3)) {
    queries.push({
      query: ent.toLowerCase().includes(primary.toLowerCase()) ? ent : `${ent} ${primary}`,
      kind: 'portrait',
    })
  }

  // 3. Broad visual photography of the primary subject so image density grows across scenes
  if (queries.length < 3) {
    queries.push({ query: `${primary} founders OR overview OR workshop`, kind: 'photo' })
  }
  queries.push({ query: coreTopic || primary, kind: 'photo' })

  // Deduplicate by lowercase query
  const seen = new Set()
  return queries.filter((q) => {
    const key = q.query.toLowerCase().trim()
    if (!key || seen.has(key)) return false
    seen.add(key)
    return true
  }).slice(0, 3)
}

async function discoverOfficialUrls(topic, timeoutMs = 2800) {
  if (!topic) return []
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const urls = []
  try {
    const [ddgRes, wikiOpenRes] = await Promise.all([
      fetch(`https://api.duckduckgo.com/?q=${encodeURIComponent(topic)}&format=json&no_html=1`, {
        headers: { 'User-Agent': 'OcitaCompanion/1.0' },
        signal: controller.signal,
      }).catch(() => null),
      fetch(
        `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(topic)}&limit=2&format=json`,
        { headers: { 'User-Agent': 'OcitaCompanion/1.0' }, signal: controller.signal }
      ).catch(() => null),
    ])

    if (ddgRes?.ok) {
      const ddg = await ddgRes.json().catch(() => null)
      for (const r of ddg?.Results || []) {
        if (r?.FirstURL && isSafePublicUrl(r.FirstURL)) urls.push(r.FirstURL)
      }
      if (ddg?.AbstractURL && isSafePublicUrl(ddg.AbstractURL) && urls.length < 2) {
        urls.push(ddg.AbstractURL)
      }
    }

    if (wikiOpenRes?.ok) {
      const openData = await wikiOpenRes.json().catch(() => null)
      const wikiUrl = openData?.[3]?.[0]
      if (wikiUrl && isSafePublicUrl(wikiUrl) && !urls.includes(wikiUrl)) {
        urls.push(wikiUrl)
      }
    }
    return [...new Set(urls)].slice(0, 2)
  } catch {
    return urls
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Coordinates live page reading + Google/web image discovery without blocking chat reliability.
 */
export async function runBrowserReaderAgent({
  messages = [],
  wantCanvas = 'none',
  searchQuery = '',
  searchResults = [],
  env = {},
  plugins = {},
  crisis = false,
}) {
  if (crisis || plugins?.browser === false) {
    return { enabled: false, pages: [], images: [], providers: [] }
  }

  const lastUser = [...(messages || [])].reverse().find((m) => m.role === 'user')?.content || ''
  const userUrls = extractUrlsFromTurn(messages)
  const needsRichMedia = wantCanvas === 'video' || wantCanvas === 'presentation'

  if (!userUrls.length && !needsRichMedia && !searchResults.length) {
    return { enabled: false, pages: [], images: [], providers: [] }
  }

  const imageQueries = needsRichMedia
    ? deriveVisualImageQueries({ userText: lastUser, searchQuery, wantCanvas })
    : []

  // Collect URLs to read: explicit user URLs first, then official homepage + top search links
  const candidateUrls = [...userUrls]
  for (const r of searchResults || []) {
    if (r?.url && !candidateUrls.includes(r.url)) candidateUrls.push(r.url)
  }

  const hasNonWikiCandidate = candidateUrls.some((u) => !/wikipedia\.org/i.test(u))
  if (!hasNonWikiCandidate && needsRichMedia) {
    const primaryTopic = extractProperEntities(lastUser)[0] || cleanSubjectPhrase(searchQuery || lastUser)
    const discovered = await discoverOfficialUrls(primaryTopic)
    for (const u of [...discovered].reverse()) {
      if (!candidateUrls.includes(u)) candidateUrls.unshift(u)
    }
  }

  const urlsToRead = candidateUrls.slice(0, 2)

  const [pagesRaw, imageBatches] = await Promise.all([
    Promise.all(urlsToRead.map((u) => fetchAndReadWebPage(u, { timeoutMs: 4000, env }))),
    Promise.all(
      imageQueries.map((q) =>
        searchImages({ query: q.query, kind: q.kind, env, maxResults: 3, timeoutMs: 4000 })
      )
    ),
  ])

  const pages = pagesRaw.filter(Boolean)
  const pageImages = pages.flatMap((p) => p.images || [])
  const searchedImages = imageBatches.flatMap((b) => b.images || [])

  // Merge: prioritize logo(s) first, then portraits, then page/search photos, deduplicated up to 8 assets
  const combinedRaw = [
    ...pageImages.filter((i) => i.kind === 'logo'),
    ...searchedImages.filter((i) => i.kind === 'logo'),
    ...searchedImages.filter((i) => i.kind === 'portrait'),
    ...pageImages.filter((i) => i.kind !== 'logo'),
    ...searchedImages.filter((i) => i.kind !== 'logo' && i.kind !== 'portrait'),
  ]

  const images = normalizeImageResults(combinedRaw, 8).map((img, idx) => ({
    id: `img${idx + 1}`,
    ...img,
  }))

  const providers = [...new Set(images.map((i) => i.provider).filter(Boolean))]

  return {
    enabled: true,
    pages: pages.map((p) => ({
      url: p.url,
      siteName: p.siteName,
      title: p.title,
      excerpt: p.excerpt,
      imageCount: p.images?.length || 0,
    })),
    images,
    providers,
  }
}

function resolveBrowserTargetUrl(rawUrl, env = {}) {
  const pub = isSafePublicUrl(rawUrl)
  if (pub) return pub
  const allowLocal =
    env?.ALLOW_LOCAL_URLS === '1' ||
    (typeof process !== 'undefined' && process?.env?.ALLOW_LOCAL_URLS === '1')
  if (!allowLocal) return ''
  try {
    const u = new URL(String(rawUrl || '').trim())
    if ((u.protocol === 'http:' || u.protocol === 'https:') && (u.hostname === '127.0.0.1' || u.hostname === 'localhost')) {
      return u.toString()
    }
  } catch {}
  return ''
}

function getRunnerConfig(env = {}) {
  const url = String(
    env?.BROWSER_RUNNER_URL ||
      (typeof process !== 'undefined' ? process.env?.BROWSER_RUNNER_URL : '') ||
      ''
  )
    .trim()
    .replace(/\/+$/, '')
  const secret = String(
    env?.BROWSER_RUNNER_SECRET ||
      (typeof process !== 'undefined' ? process.env?.BROWSER_RUNNER_SECRET : '') ||
      ''
  ).trim()
  return { url, secret, enabled: Boolean(url) }
}

export async function callBrowserRunner(path, body = {}, env = {}, { timeoutMs = 20_000 } = {}) {
  const cfg = getRunnerConfig(env)
  if (!cfg.enabled) return null

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const headers = { 'Content-Type': 'application/json' }
    if (cfg.secret) headers.Authorization = `Bearer ${cfg.secret}`
    const res = await fetch(`${cfg.url}${path}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    })
    if (!res.ok) return null
    const data = await res.json().catch(() => null)
    return data && data.ok ? data : null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

function isLoginGoal(text = '') {
  return /\b(log\s*in|sign\s*in|sign\s*up|auth|authenticate|account|dashboard)\b/i.test(String(text || ''))
}

function formatRunnerSnapshot(runnerState, { artifactId, steps = [], statusOverride = '', goal = '' } = {}) {
  const currentUrl = runnerState?.currentUrl || ''
  const title = runnerState?.title || (currentUrl ? currentUrl.replace(/^https?:\/\//, '') : 'New Tab')
  const loginPause =
    statusOverride ||
    (runnerState?.loginFormDetected && isLoginGoal(goal) ? 'awaiting_user_login' : 'done')

  return {
    id: artifactId,
    type: 'browser',
    title,
    currentUrl,
    faviconUrl: runnerState?.faviconUrl || '',
    screenshotDataUrl: runnerState?.screenshotDataUrl || '',
    runnerConnected: true,
    loginFormDetected: Boolean(runnerState?.loginFormDetected),
    tabs: Array.isArray(runnerState?.tabs) ? runnerState.tabs : [],
    activeTabId: runnerState?.activeTabId || '',
    viewport: runnerState?.viewport || { width: 1280, height: 800 },
    status: loginPause,
    summary:
      runnerState?.summary ||
      (currentUrl ? `Loaded ${currentUrl} in live Chromium.` : 'New tab ready in live Chromium.'),
    pages: currentUrl
      ? [
          {
            url: currentUrl,
            siteName: title,
            title,
            excerpt: runnerState?.summary || '',
            faviconUrl: runnerState?.faviconUrl || '',
          },
        ]
      : [],
    elements: Array.isArray(runnerState?.elements) ? runnerState.elements : [],
    images: [],
    steps: [...steps],
  }
}

/**
 * Single-pass Gemini Decision 1/2 (or Clef) browser action router:
 * ranks up to 12 interactive DOM elements cleanly with zero text output tokens
 * so interactive Playwright / CDP Browser steps stay fast.
 */
export async function chooseBrowserActionWithDecisions({
  goal,
  pageUrl = '',
  elements = [],
  loginFormDetected = false,
  env = {},
} = {}) {
  const cleanGoal = cleanSnippetText(goal, 240)
  const list = Array.isArray(elements) ? elements.slice(0, 12) : []
  if (!cleanGoal) return { action: 'done', index: -1, source: 'none' }

  if (loginFormDetected && isLoginGoal(cleanGoal)) {
    return { action: 'pause_for_login', index: -1, source: 'login-safety-handoff' }
  }
  if (!list.length) return { action: 'done', index: -1, source: 'none' }

  const elementMap = {}
  const lines = list.map((el, i) => {
    const id = `el_${i}`
    const label = cleanSnippetText(el.label || el.text || el.ariaLabel || el.tag || `Element ${i}`, 90)
    elementMap[id] = `${el.tag || 'button'}: ${label}`
    return `[${id}] <${el.tag || 'button'}${el.inputType ? ` type="${el.inputType}"` : ''}> "${label}"`
  })
  elementMap.finish = 'Goal is already satisfied on the current page'

  const state = `Browser goal: ${cleanGoal}\nURL: ${pageUrl || 'unknown'}\nInteractive elements:\n${lines.join('\n')}`
  const questions = {
    nextAction: {
      type: 'choice',
      instructions:
        'Pick the single best element id to click/interact with next (prefer Login/Sign in/primary CTA when requested), or finish.',
      criteria: elementMap,
    },
    needsScroll: {
      type: 'noul',
      instructions: 'Is the target likely below the current fold and requiring a scroll first?',
      criteria: { true: 'Scroll down needed', false: 'Visible on screen' },
    },
  }

  const answers = await callSystemOne({
    state,
    questions,
    env,
    timeoutMs: 2400,
    prefer: 'gemini',
    geminiModels: ['gemini-decision-1', 'gemini-decision-2'],
  })
  const picked = answers?.nextAction?.choice || answers?.nextAction?.label
  if (picked === 'finish') return { action: 'done', index: -1, source: 'decisions' }
  if (typeof picked === 'string' && picked.startsWith('el_')) {
    const index = Number(picked.slice(3))
    if (Number.isInteger(index) && index >= 0 && index < list.length) {
      return {
        action: answers?.needsScroll?.noul >= 0.7 ? 'scroll_and_click' : 'click',
        index,
        element: list[index],
        source: 'decisions',
      }
    }
  }

  // Deterministic keyword tie-breaker when Gemini Decision key isn't set or returned ambiguous
  const wantLogin = isLoginGoal(cleanGoal)
  if (wantLogin) {
    const loginIdx = list.findIndex((el) =>
      /\b(log\s*in|sign\s*in|get\s*started|account|portal)\b/i.test(el.label || '')
    )
    if (loginIdx !== -1) {
      return { action: 'click', index: loginIdx, element: list[loginIdx], source: 'heuristic' }
    }
  }
  return { action: 'click', index: 0, element: list[0], source: 'heuristic' }
}

async function runRunnerLoop({
  targetUrl = '',
  effectiveGoal = '',
  wantNewTab = false,
  sessionId = 'default',
  artifactId,
  env = {},
  emitSnapshot,
}) {
  const steps = []

  if (wantNewTab) {
    steps.push({
      id: `step-${steps.length + 1}`,
      action: 'new_tab',
      target: targetUrl || 'New Tab',
      status: 'running',
      detail: targetUrl ? `Opening a new Chrome tab to ${targetUrl}...` : 'Opening a new Chrome tab...',
      router: 'chromium-runner',
    })
    const opened = await callBrowserRunner(
      '/tab/new',
      { sessionId, url: targetUrl },
      env,
      { timeoutMs: 22_000 }
    )
    if (!opened) return null
    steps[0] = {
      ...steps[0],
      status: 'ok',
      detail: targetUrl ? `Opened new tab at ${opened.currentUrl || targetUrl}.` : 'Opened blank Chrome tab.',
    }
    let state = opened
    await emitSnapshot(
      formatRunnerSnapshot(state, { artifactId, steps, statusOverride: 'routing', goal: effectiveGoal })
    )
    return continueDecisionLoopOnRunner({ state, steps, effectiveGoal, sessionId, artifactId, env, emitSnapshot })
  }

  if (targetUrl) {
    steps.push({
      id: 'step-1',
      action: 'navigate',
      target: targetUrl,
      status: 'running',
      detail: `Loading ${targetUrl} in live Chromium...`,
      router: 'chromium-runner',
    })
    await emitSnapshot({
      id: artifactId,
      type: 'browser',
      title: targetUrl.replace(/^https?:\/\//, ''),
      currentUrl: targetUrl,
      runnerConnected: true,
      tabs: [],
      status: 'navigating',
      summary: `Loading ${targetUrl} in live Chromium...`,
      pages: [],
      elements: [],
      images: [],
      steps: [...steps],
    })
    const navigated = await callBrowserRunner(
      '/navigate',
      { sessionId, url: targetUrl },
      env,
      { timeoutMs: 22_000 }
    )
    if (!navigated) return null
    steps[0] = {
      ...steps[0],
      status: 'ok',
      detail: `Loaded "${navigated.title || targetUrl}" in live Chromium (${navigated.elements?.length || 0} controls).`,
    }
    await emitSnapshot(
      formatRunnerSnapshot(navigated, { artifactId, steps, statusOverride: 'routing', goal: effectiveGoal })
    )
    return continueDecisionLoopOnRunner({
      state: navigated,
      steps,
      effectiveGoal,
      sessionId,
      artifactId,
      env,
      emitSnapshot,
    })
  }

  const current = await callBrowserRunner('/session/state', { sessionId }, env, { timeoutMs: 15_000 })
  if (!current) return null
  steps.push({
    id: 'step-1',
    action: 'open_panel',
    target: current.currentUrl || 'Live Chromium',
    status: 'ok',
    detail: current.currentUrl
      ? `Attached to active Chrome tab (${current.currentUrl}).`
      : 'Live Chrome tab open and ready.',
    router: 'chromium-runner',
  })
  await emitSnapshot(
    formatRunnerSnapshot(current, { artifactId, steps, statusOverride: 'done', goal: effectiveGoal })
  )
  return continueDecisionLoopOnRunner({
    state: current,
    steps,
    effectiveGoal,
    sessionId,
    artifactId,
    env,
    emitSnapshot,
  })
}

async function continueDecisionLoopOnRunner({
  state,
  steps,
  effectiveGoal,
  sessionId,
  artifactId,
  env,
  emitSnapshot,
}) {
  let latest = state
  const shouldClickGoal =
    Boolean(effectiveGoal) &&
    /\b(click|log\s*in|sign\s*in|sign\s*up|pricing|about|features|docs|dashboard|open|find|explore|submit|button|menu)\b/i.test(
      effectiveGoal
    )

  if (!shouldClickGoal) {
    return emitSnapshot(
      formatRunnerSnapshot(latest, { artifactId, steps, statusOverride: 'done', goal: effectiveGoal })
    )
  }

  for (let hop = 0; hop < 3; hop++) {
    if (latest.loginFormDetected && isLoginGoal(effectiveGoal)) {
      steps.push({
        id: `step-${steps.length + 1}`,
        action: 'pause_for_login',
        target: latest.currentUrl || 'Login Form',
        status: 'paused',
        detail:
          'Login form detected — paused so you can type your email/password safely in the live Chrome view.',
        router: 'login-safety-handoff',
      })
      return emitSnapshot(
        formatRunnerSnapshot(latest, {
          artifactId,
          steps,
          statusOverride: 'awaiting_user_login',
          goal: effectiveGoal,
        })
      )
    }

    const candidates = (latest.elements || []).filter((e) => e.tag === 'button' || e.tag === 'link')
    if (!candidates.length) break

    const decision = await chooseBrowserActionWithDecisions({
      goal: effectiveGoal,
      pageUrl: latest.currentUrl,
      elements: candidates,
      loginFormDetected: latest.loginFormDetected,
      env,
    })

    if (decision.action === 'pause_for_login') {
      steps.push({
        id: `step-${steps.length + 1}`,
        action: 'pause_for_login',
        target: latest.currentUrl || 'Login Form',
        status: 'paused',
        detail: 'Login form reached — paused for your credentials.',
        router: decision.source,
      })
      return emitSnapshot(
        formatRunnerSnapshot(latest, {
          artifactId,
          steps,
          statusOverride: 'awaiting_user_login',
          goal: effectiveGoal,
        })
      )
    }

    if (decision.action === 'done' || !decision.element) break

    const stepId = `step-${steps.length + 1}`
    steps.push({
      id: stepId,
      action: decision.action,
      target: decision.element.label || decision.element.url,
      status: 'running',
      detail: `Clicking "${decision.element.label}" via ${decision.source} (Decision 1->2)...`,
      router: decision.source,
    })
    await emitSnapshot(
      formatRunnerSnapshot(latest, { artifactId, steps, statusOverride: 'navigating', goal: effectiveGoal })
    )

    const nextState = await callBrowserRunner(
      '/act',
      {
        sessionId,
        action: 'click_element',
        rect: decision.element.rect,
        url: decision.element.url,
      },
      env,
      { timeoutMs: 20_000 }
    )

    if (!nextState) {
      steps[steps.length - 1] = {
        ...steps[steps.length - 1],
        status: 'error',
        detail: `Click timed out on "${decision.element.label}".`,
      }
      break
    }

    latest = nextState
    steps[steps.length - 1] = {
      ...steps[steps.length - 1],
      status: 'ok',
      detail: `Clicked "${decision.element.label}" -> now at ${latest.currentUrl || latest.title}.`,
    }

    if (latest.loginFormDetected && isLoginGoal(effectiveGoal)) {
      steps.push({
        id: `step-${steps.length + 1}`,
        action: 'pause_for_login',
        target: latest.currentUrl || 'Login Form',
        status: 'paused',
        detail:
          'Opened login screen — paused cleanly so you can enter your credentials safely.',
        router: 'login-safety-handoff',
      })
      return emitSnapshot(
        formatRunnerSnapshot(latest, {
          artifactId,
          steps,
          statusOverride: 'awaiting_user_login',
          goal: effectiveGoal,
        })
      )
    }

    await emitSnapshot(
      formatRunnerSnapshot(latest, { artifactId, steps, statusOverride: 'routing', goal: effectiveGoal })
    )

    // Avoid repeating identical button clicks if the page didn't change
    if (hop === 0 && !isLoginGoal(effectiveGoal)) break
  }

  return emitSnapshot(
    formatRunnerSnapshot(latest, { artifactId, steps, statusOverride: 'done', goal: effectiveGoal })
  )
}

/**
 * Handles direct UI commands from BrowserCanvasView (new tab, switch tab, back/forward,
 * screenshot coordinate clicks, direct typing/credential entry, scrolling, Gemini auto-step).
 */
export async function runBrowserCanvasCommand({
  command,
  sessionId = 'default',
  url = '',
  tabId = '',
  direction = '',
  x = 0,
  y = 0,
  text = '',
  submit = false,
  replace = false,
  deltaY = 420,
  key = 'Enter',
  rect = null,
  index = null,
  goal = '',
  artifactId = `browser_${Date.now().toString(36)}`,
  steps = [],
  env = {},
} = {}) {
  const runnerCfg = getRunnerConfig(env)
  if (runnerCfg.enabled) {
    let nextState = null
    const nextSteps = Array.isArray(steps) ? [...steps] : []

    if (command === 'new_tab') {
      nextState = await callBrowserRunner('/tab/new', { sessionId, url }, env)
      if (nextState) {
        nextSteps.push({
          id: `step-${nextSteps.length + 1}`,
          action: 'new_tab',
          target: url || 'New Tab',
          status: 'ok',
          detail: url ? `Opened new tab at ${nextState.currentUrl || url}.` : 'Opened blank Chrome tab.',
          router: 'user',
        })
      }
    } else if (command === 'switch_tab') {
      nextState = await callBrowserRunner('/tab/switch', { sessionId, tabId }, env)
    } else if (command === 'close_tab') {
      nextState = await callBrowserRunner('/tab/close', { sessionId, tabId }, env)
    } else if (command === 'history') {
      nextState = await callBrowserRunner('/history', { sessionId, direction }, env)
    } else if (command === 'navigate') {
      nextState = await callBrowserRunner('/navigate', { sessionId, url }, env)
      if (nextState) {
        nextSteps.push({
          id: `step-${nextSteps.length + 1}`,
          action: 'navigate',
          target: nextState.currentUrl || url,
          status: 'ok',
          detail: `Navigated to ${nextState.title || nextState.currentUrl}.`,
          router: 'user',
        })
      }
    } else if (command === 'click_coords') {
      nextState = await callBrowserRunner('/act', { sessionId, action: 'click_coords', x, y }, env)
      if (nextState) {
        nextSteps.push({
          id: `step-${nextSteps.length + 1}`,
          action: 'click',
          target: `(${Math.round(x)}, ${Math.round(y)})`,
          status: 'ok',
          detail: `Clicked viewport at (${Math.round(x)}, ${Math.round(y)}).`,
          router: 'user',
        })
      }
    } else if (command === 'click_element') {
      nextState = await callBrowserRunner('/act', { sessionId, action: 'click_element', rect, index, url }, env)
      if (nextState) {
        nextSteps.push({
          id: `step-${nextSteps.length + 1}`,
          action: 'click',
          target: goal || url || 'element',
          status: 'ok',
          detail: `Clicked element -> ${nextState.currentUrl || nextState.title}.`,
          router: 'user',
        })
      }
    } else if (command === 'type') {
      nextState = await callBrowserRunner('/act', { sessionId, action: 'type', text, submit, replace, rect, index }, env)
      if (nextState) {
        nextSteps.push({
          id: `step-${nextSteps.length + 1}`,
          action: 'type',
          target: submit ? 'Input + Enter' : 'Input',
          status: 'ok',
          detail: 'Typed input into active Chrome field.',
          router: 'user',
        })
      }
    } else if (command === 'press_key') {
      nextState = await callBrowserRunner('/act', { sessionId, action: 'press_key', key }, env)
    } else if (command === 'scroll') {
      nextState = await callBrowserRunner('/act', { sessionId, action: 'scroll', deltaY }, env)
    } else if (command === 'auto_step') {
      return runInteractiveBrowserSession({
        messages: goal ? [{ role: 'user', content: goal }] : [],
        url,
        goal,
        sessionId,
        env,
      })
    } else {
      nextState = await callBrowserRunner('/session/state', { sessionId }, env)
    }

    if (nextState) {
      return formatRunnerSnapshot(nextState, {
        artifactId,
        steps: nextSteps.slice(-12),
        goal,
      })
    }
  }

  // Fallback when VPS runner is not configured yet: run stateless reader navigation
  return runInteractiveBrowserSession({
    messages: goal ? [{ role: 'user', content: goal }] : [],
    url,
    goal,
    sessionId,
    env,
  })
}

/**
 * Runs a live multi-step Browser session that streams progress directly to the right-side Browser panel
 * (`type: 'browser'`), using the persistent VPS Chromium runner when configured, or SPA reader fallback.
 */
export async function runInteractiveBrowserSession({
  messages = [],
  url = '',
  goal = '',
  sessionId = 'default',
  env = {},
  onStep,
} = {}) {
  const urls = extractUrlsFromTurn(messages)
  const targetUrl = resolveBrowserTargetUrl(url || urls[0] || '', env)
  const artifactId = `browser_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
  const lastUser = [...(Array.isArray(messages) ? messages : [])].reverse().find((m) => m.role === 'user')?.content || ''
  const effectiveGoal = goal || lastUser || (targetUrl ? `Inspect ${targetUrl}` : 'Open interactive browser')
  const wantNewTab =
    /\bnew\s+tab\b/i.test(effectiveGoal) ||
    (Boolean(targetUrl) && /\b(open|launch)\b/i.test(effectiveGoal))

  const emitSnapshot = async (snapshot) => {
    if (typeof onStep === 'function') {
      await onStep(snapshot)
    }
    return snapshot
  }

  // Prefer real Chromium runner (live clicks, typing, tabs, JPEG screenshots, Login pause) when configured
  if (getRunnerConfig(env).enabled) {
    const runnerArtifact = await runRunnerLoop({
      targetUrl,
      effectiveGoal,
      wantNewTab,
      sessionId,
      artifactId,
      env,
      emitSnapshot,
    })
    if (runnerArtifact) return runnerArtifact
  }

  if (!targetUrl) {
    const readyArtifact = {
      id: artifactId,
      type: 'browser',
      title: 'New Tab — Live Browser',
      currentUrl: '',
      faviconUrl: '',
      runnerConnected: false,
      tabs: [{ id: 'tab-local-1', url: '', title: 'New Tab', active: true }],
      activeTabId: 'tab-local-1',
      status: 'ready',
      summary:
        'Browser panel open and ready. Enter a website (like ferasetu.com) or connect BROWSER_RUNNER_URL for live Chromium clicks, login pause, and screenshots.',
      pages: [],
      elements: [],
      images: [],
      steps: [
        {
          id: 'step-1',
          action: 'open_panel',
          target: 'Live Browser Tab',
          status: 'ok',
          detail: 'Waiting for a URL or domain to navigate.',
          router: 'browser-agent',
        },
      ],
    }
    return emitSnapshot(readyArtifact)
  }

  const steps = [
    {
      id: 'step-1',
      action: wantNewTab ? 'new_tab' : 'navigate',
      target: targetUrl,
      status: 'running',
      detail: `Opening ${targetUrl} in headless reader...`,
      router: 'browser-agent',
    },
  ]

  await emitSnapshot({
    id: artifactId,
    type: 'browser',
    title: targetUrl.replace(/^https?:\/\//, ''),
    currentUrl: targetUrl,
    runnerConnected: false,
    tabs: [{ id: 'tab-local-1', url: targetUrl, title: targetUrl.replace(/^https?:\/\//, ''), active: true }],
    activeTabId: 'tab-local-1',
    status: 'navigating',
    summary: `Loading ${targetUrl}...`,
    pages: [],
    elements: [],
    images: [],
    steps: [...steps],
  })

  const page1 = await fetchAndReadWebPage(targetUrl, { timeoutMs: 4800, env })
  if (!page1) {
    steps[0] = {
      ...steps[0],
      status: 'error',
      detail: `Could not reach ${targetUrl} within timeout.`,
    }
    return emitSnapshot({
      id: artifactId,
      type: 'browser',
      title: targetUrl.replace(/^https?:\/\//, ''),
      currentUrl: targetUrl,
      runnerConnected: false,
      tabs: [{ id: 'tab-local-1', url: targetUrl, title: targetUrl.replace(/^https?:\/\//, ''), active: true }],
      activeTabId: 'tab-local-1',
      status: 'error',
      summary: `Could not load ${targetUrl} cleanly right now.`,
      pages: [],
      elements: [],
      images: [],
      steps: [...steps],
    })
  }

  steps[0] = {
    ...steps[0],
    status: 'ok',
    detail: `Loaded "${page1.title}" (${page1.excerpt.length} chars read${page1.elements?.length ? `, ${page1.elements.length} controls` : ''}).`,
  }

  const pages = [
    {
      url: page1.url,
      siteName: page1.siteName,
      title: page1.title,
      excerpt: page1.excerpt,
      description: page1.description,
      faviconUrl: page1.faviconUrl,
    },
  ]

  let activePage = page1
  let allImages = page1.images || []

  const snapshot1 = {
    id: artifactId,
    type: 'browser',
    title: page1.title || page1.siteName || targetUrl,
    currentUrl: page1.url,
    faviconUrl: page1.faviconUrl || '',
    screenshotDataUrl: page1.screenshotDataUrl,
    runnerConnected: false,
    tabs: [
      {
        id: 'tab-local-1',
        url: page1.url,
        title: page1.title || page1.siteName || targetUrl,
        active: true,
      },
    ],
    activeTabId: 'tab-local-1',
    status: page1.elements?.length > 0 ? 'routing' : 'done',
    summary: page1.excerpt || page1.description || `Opened ${page1.url}.`,
    pages: [...pages],
    elements: page1.elements || [],
    images: allImages,
    steps: [...steps],
  }
  await emitSnapshot(snapshot1)

  const actionableLinks = (page1.elements || []).filter((e) => e.tag === 'link' && e.url && e.url !== page1.url)
  const shouldAutoFollow =
    actionableLinks.length > 0 &&
    /\b(click|check|find|pricing|about|features|docs|how|what|explore|open|log\s*in|sign\s*in)\b/i.test(
      effectiveGoal
    )

  if (shouldAutoFollow) {
    const decision = await chooseBrowserActionWithDecisions({
      goal: effectiveGoal,
      pageUrl: page1.url,
      elements: actionableLinks,
      env,
    })

    if (decision.action !== 'done' && decision.element?.url && decision.element.url !== page1.url) {
      steps.push({
        id: 'step-2',
        action: decision.action,
        target: decision.element.label || decision.element.url,
        url: decision.element.url,
        status: 'running',
        detail: `Following "${decision.element.label}" (${decision.source})...`,
        router: decision.source,
      })
      await emitSnapshot({ ...snapshot1, status: 'navigating', steps: [...steps] })

      const page2 = await fetchAndReadWebPage(decision.element.url, { timeoutMs: 4000, env })
      if (page2) {
        activePage = page2
        pages.push({
          url: page2.url,
          siteName: page2.siteName,
          title: page2.title,
          excerpt: page2.excerpt,
          description: page2.description,
          faviconUrl: page2.faviconUrl,
        })
        allImages = normalizeImageResults([...allImages, ...(page2.images || [])], 8)
        steps[1] = {
          ...steps[1],
          status: 'ok',
          detail: `Navigated to "${page2.title}" (${page2.excerpt.length} chars read).`,
        }
      } else {
        steps[1] = {
          ...steps[1],
          status: 'skipped',
          detail: `Kept primary view (${decision.element.url} timed out).`,
        }
      }
    }
  }

  return emitSnapshot({
    id: artifactId,
    type: 'browser',
    title: activePage.title || page1.title || targetUrl,
    currentUrl: activePage.url,
    faviconUrl: activePage.faviconUrl || page1.faviconUrl || '',
    screenshotDataUrl: activePage.screenshotDataUrl || page1.screenshotDataUrl,
    runnerConnected: false,
    tabs: [
      {
        id: 'tab-local-1',
        url: activePage.url,
        title: activePage.title || page1.title || targetUrl,
        active: true,
      },
    ],
    activeTabId: 'tab-local-1',
    status: 'done',
    summary: activePage.excerpt || page1.excerpt || activePage.description || `Browsed ${activePage.url}.`,
    pages,
    elements: activePage.elements || page1.elements || [],
    images: allImages,
    steps,
  })
}

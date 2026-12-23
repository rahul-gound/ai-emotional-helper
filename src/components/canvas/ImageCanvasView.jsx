import React from 'react'
import {
  Check,
  Code2,
  Copy,
  Download,
  Image as ImageIcon,
  MessageSquarePlus,
  RotateCcw,
  SplitSquareHorizontal,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { useAppStore } from '@/store/useAppStore.ts'
import { cn } from '@/lib/utils'

function sanitizeClientSvg(raw, width = 1200, height = 675) {
  let svg = String(raw || '').trim()
  if (!svg) return ''
  svg = svg
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<script\b[^>]*\/?>/gi, '')
    .replace(/<foreignObject\b[^>]*>[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, '')
    .replace(/<object\b[^>]*>[\s\S]*?<\/object>/gi, '')
    .replace(/<embed\b[^>]*\/?>/gi, '')
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\b(?:href|xlink:href|src)\s*=\s*["']\s*(?:javascript|vbscript|data\s*:\s*text\/html)[^"']*["']/gi, '')
    .replace(/url\(\s*["']?\s*(?:javascript|vbscript):[^)]*\)/gi, 'none')

  const idx = svg.search(/<svg\b/i)
  if (idx === -1) return ''
  svg = svg.slice(idx)
  svg = svg.replace(/^<svg\b([^>]*)>/i, (_, attrs) => {
    let nextAttrs = attrs || ''
    if (!/\bxmlns\s*=/i.test(nextAttrs)) nextAttrs += ' xmlns="http://www.w3.org/2000/svg"'
    if (!/\bviewBox\s*=/i.test(nextAttrs)) nextAttrs += ` viewBox="0 0 ${width} ${height}"`
    return `<svg${nextAttrs}>`
  })
  return svg
}

function validateSvgMarkup(svg) {
  if (!svg || !/<svg\b/i.test(svg)) return 'SVG must include an <svg> root element.'
  if (typeof DOMParser === 'undefined') return null
  try {
    const parser = new DOMParser()
    const doc = parser.parseFromString(svg, 'image/svg+xml')
    const err = doc.querySelector('parsererror')
    if (err) return err.textContent?.split('\n')[0]?.slice(0, 120) || 'Invalid SVG XML syntax.'
    return null
  } catch {
    return 'Could not parse SVG markup.'
  }
}

export function imageToMarkdown(artifact) {
  if (!artifact) return ''
  const lines = [
    `# ${artifact.title || 'Programmatic Image'}`,
    '',
    artifact.caption ? `${artifact.caption}\n` : '',
    `Style: ${artifact.style || 'diagram'} · Size: ${artifact.width || 1200}×${artifact.height || 675} (${artifact.aspect || '16:9'})`,
    '',
    '```svg',
    artifact.svg || '',
    '```',
  ]
  return lines.filter((l) => l !== undefined).join('\n').trim()
}

export function imageToHtml(artifact) {
  const safeTitle = String(artifact?.title || 'Programmatic Image')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
  const safeCaption = String(artifact?.caption || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
  const svg = sanitizeClientSvg(artifact?.svg || '', artifact?.width || 1200, artifact?.height || 675)
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${safeTitle}</title>
<style>
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #0b1120; color: #f8fafc; font-family: Inter, ui-sans-serif, system-ui, sans-serif; padding: 24px; }
  figure { margin: 0; max-width: 1200px; width: 100%; }
  .frame { border-radius: 16px; overflow: hidden; box-shadow: 0 24px 60px rgba(0,0,0,0.45); border: 1px solid rgba(255,255,255,0.1); background: #0f172a; }
  svg { display: block; width: 100%; height: auto; }
  figcaption { margin-top: 14px; text-align: center; color: #94a3b8; font-size: 14px; }
</style>
</head>
<body>
  <figure>
    <div class="frame">${svg}</div>
    ${safeCaption ? `<figcaption>${safeCaption}</figcaption>` : ''}
  </figure>
</body>
</html>`
}

const QUICK_REFINES = [
  { label: 'Add clearer labels', prompt: '@image Refine this graphic with clearer labels and legend callouts: ' },
  { label: 'Light editorial style', prompt: '@image Redesign this graphic in a clean light porcelain editorial theme: ' },
  { label: 'Turn into slides', prompt: '@presentation Build a slide deck based on: ' },
  { label: 'Animate as video', prompt: '@video Animate an explainer video walking through: ' },
]

export function ImageCanvasView({ artifact, onAskOcita }) {
  const activeSessionId = useAppStore((s) => s.activeId)
  const updateArtifact = useAppStore((s) => s.updateArtifact)

  const width = artifact?.width || 1200
  const height = artifact?.height || 675
  const [viewMode, setViewMode] = React.useState('preview') // 'preview' | 'split' | 'code'
  const [zoom, setZoom] = React.useState(1)
  const [draftSvg, setDraftSvg] = React.useState(artifact?.svg || '')
  const [activeSvg, setActiveSvg] = React.useState(artifact?.svg || '')
  const [copiedSvg, setCopiedSvg] = React.useState(false)
  const [exportingPng, setExportingPng] = React.useState(false)
  const [exportError, setExportError] = React.useState('')

  React.useEffect(() => {
    setDraftSvg(artifact?.svg || '')
    setActiveSvg(artifact?.svg || '')
    setZoom(1)
    setExportError('')
  }, [artifact?.id, artifact?.svg])

  const safeSvg = React.useMemo(
    () => sanitizeClientSvg(activeSvg, width, height),
    [activeSvg, width, height]
  )
  const xmlError = React.useMemo(() => validateSvgMarkup(safeSvg), [safeSvg])

  const [blobUrl, setBlobUrl] = React.useState('')
  React.useEffect(() => {
    if (!safeSvg || xmlError) {
      setBlobUrl('')
      return
    }
    const blob = new Blob([safeSvg], { type: 'image/svg+xml;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    setBlobUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [safeSvg, xmlError])

  const applyCode = () => {
    const cleaned = sanitizeClientSvg(draftSvg, width, height)
    setActiveSvg(cleaned || draftSvg)
    if (activeSessionId && artifact?.id && cleaned) {
      updateArtifact(activeSessionId, artifact.id, { svg: cleaned })
    }
  }

  const resetCode = () => {
    const orig = artifact?.svg || ''
    setDraftSvg(orig)
    setActiveSvg(orig)
  }

  const copySvg = async () => {
    try {
      await navigator.clipboard.writeText(safeSvg || draftSvg)
      setCopiedSvg(true)
      setTimeout(() => setCopiedSvg(false), 1600)
    } catch {
      /* ignore */
    }
  }

  const downloadSvg = () => {
    if (!safeSvg) return
    const slug = (artifact?.title || 'graphic')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40)
    const blob = new Blob([safeSvg], { type: 'image/svg+xml;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${slug || 'graphic'}.svg`
    a.click()
    URL.revokeObjectURL(url)
  }

  const downloadPng = async () => {
    if (!blobUrl || exportingPng) return
    setExportingPng(true)
    setExportError('')
    try {
      const scale = 2
      const canvas = document.createElement('canvas')
      canvas.width = width * scale
      canvas.height = height * scale
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('Canvas unavailable')

      await new Promise((resolve, reject) => {
        const img = new window.Image()
        img.onload = () => {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
          resolve()
        }
        img.onerror = () => reject(new Error('Could not rasterize SVG'))
        img.src = blobUrl
      })

      const pngUrl = canvas.toDataURL('image/png')
      const slug = (artifact?.title || 'graphic')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 40)
      const a = document.createElement('a')
      a.href = pngUrl
      a.download = `${slug || 'graphic'}-2x.png`
      a.click()
    } catch (err) {
      setExportError(err?.message || 'PNG export failed — try downloading SVG instead.')
    } finally {
      setExportingPng(false)
    }
  }

  const dirty = draftSvg.trim() !== activeSvg.trim()

  return (
    <div className="flex h-full flex-col bg-[hsl(var(--bg))]">
      {/* Studio Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[hsl(var(--ink))]/[0.08] bg-[hsl(var(--card))] px-3.5 py-2">
        <div className="flex items-center gap-1 rounded-md border border-[hsl(var(--ink))]/[0.09] bg-[hsl(var(--surface-2))] p-0.5">
          {[
            { id: 'preview', label: 'Preview', icon: ImageIcon },
            { id: 'split', label: 'Split', icon: SplitSquareHorizontal },
            { id: 'code', label: 'SVG Code', icon: Code2 },
          ].map((tab) => {
            const Icon = tab.icon
            const active = viewMode === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setViewMode(tab.id)}
                className={cn(
                  'inline-flex h-7 items-center gap-1.5 rounded-sm px-2.5 text-[0.75rem] font-medium transition-colors',
                  active ? 'bg-[hsl(var(--card))] text-ink shadow-soft' : 'text-soft hover:text-ink'
                )}
              >
                <Icon className="h-3.5 w-3.5" strokeWidth={1.6} />
                <span>{tab.label}</span>
              </button>
            )
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {viewMode !== 'code' && (
            <div className="inline-flex h-7 items-center gap-1 rounded-md border border-[hsl(var(--ink))]/[0.09] bg-[hsl(var(--surface-2))] px-1">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                aria-label="Zoom out"
                className="flex h-5 w-5 items-center justify-center rounded text-soft hover:text-ink"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <span className="min-w-[40px] text-center font-mono text-[0.7rem] tabular-nums text-soft">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(2, Number((z + 0.25).toFixed(2))))}
                aria-label="Zoom in"
                className="flex h-5 w-5 items-center justify-center rounded text-soft hover:text-ink"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={copySvg}
            className="inline-flex h-7 items-center gap-1.5 rounded-md border border-[hsl(var(--ink))]/[0.1] bg-[hsl(var(--surface-2))] px-2.5 text-[0.72rem] font-medium text-soft transition-colors hover:text-ink"
          >
            {copiedSvg ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copiedSvg ? 'Copied' : 'Copy SVG'}</span>
          </button>
          <button
            type="button"
            onClick={downloadSvg}
            className="inline-flex h-7 items-center gap-1.5 rounded-md border border-[hsl(var(--ink))]/[0.1] bg-[hsl(var(--surface-2))] px-2.5 text-[0.72rem] font-medium text-soft transition-colors hover:text-ink"
          >
            <Download className="h-3.5 w-3.5" />
            <span>.svg</span>
          </button>
          <button
            type="button"
            onClick={downloadPng}
            disabled={exportingPng || !blobUrl}
            className="inline-flex h-7 items-center gap-1.5 rounded-md bg-[hsl(var(--accent))] px-2.5 text-[0.72rem] font-medium text-[hsl(var(--accent-foreground))] shadow-inset transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{exportingPng ? 'Exporting…' : 'PNG 2×'}</span>
          </button>
        </div>
      </div>

      {/* Main workspace */}
      <div
        className={cn(
          'grid min-h-0 flex-1',
          viewMode === 'split' ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'
        )}
      >
        {viewMode !== 'code' && (
          <div className="overlay-scroll flex min-h-0 flex-col items-center justify-center overflow-auto bg-[radial-gradient(hsl(var(--ink))_1px,transparent_1px)] p-5 [background-size:18px_18px] [background-color:hsl(var(--surface-2))]/40">
            {xmlError ? (
              <div className="max-w-md rounded-lg border border-[hsl(var(--danger))]/35 bg-[hsl(var(--card))] p-4 text-[0.8125rem] text-ink">
                <p className="font-medium text-[hsl(var(--danger))]">SVG syntax issue</p>
                <p className="mt-1 text-soft">{xmlError}</p>
              </div>
            ) : blobUrl ? (
              <div
                className="overflow-hidden rounded-xl border border-[hsl(var(--ink))]/[0.12] bg-[#0b1220] shadow-soft transition-transform duration-150"
                style={{
                  width: zoom === 1 ? '100%' : `${Math.round(zoom * 100)}%`,
                  maxWidth: zoom === 1 ? '920px' : 'none',
                  aspectRatio: `${width} / ${height}`,
                }}
              >
                <img
                  src={blobUrl}
                  alt={artifact?.title || 'Programmatic SVG graphic'}
                  className="block h-full w-full select-none object-contain"
                />
              </div>
            ) : (
              <p className="text-[0.8125rem] text-soft">Preparing SVG preview…</p>
            )}

            <div className="mt-3 flex flex-wrap items-center justify-center gap-2 text-[0.75rem] text-muted-ink">
              <span className="rounded bg-[hsl(var(--card))] px-2 py-0.5 font-mono">
                {width}×{height}
              </span>
              <span className="rounded bg-[hsl(var(--card))] px-2 py-0.5 capitalize">
                {artifact?.style || 'diagram'}
              </span>
              <span className="rounded bg-[hsl(var(--card))] px-2 py-0.5 capitalize">
                {artifact?.theme || 'midnight'}
              </span>
              {artifact?.caption && <span className="max-w-lg text-center text-soft">{artifact.caption}</span>}
            </div>
            {exportError && (
              <p className="mt-2 text-[0.75rem] text-[hsl(var(--danger))]">{exportError}</p>
            )}
          </div>
        )}

        {viewMode !== 'preview' && (
          <div className="flex min-h-0 flex-col border-t border-[hsl(var(--ink))]/[0.08] bg-[hsl(var(--card))] lg:border-l lg:border-t-0">
            <div className="flex items-center justify-between gap-2 border-b border-[hsl(var(--ink))]/[0.07] px-3 py-2 text-[0.75rem]">
              <span className="font-mono text-soft">vector-source.svg</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={resetCode}
                  disabled={!dirty}
                  className="inline-flex h-7 items-center gap-1 rounded border border-[hsl(var(--ink))]/[0.1] px-2 text-[0.7rem] text-soft hover:text-ink disabled:opacity-40"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Reset</span>
                </button>
                <button
                  type="button"
                  onClick={applyCode}
                  disabled={!dirty}
                  className="inline-flex h-7 items-center gap-1 rounded bg-[hsl(var(--accent))] px-2.5 text-[0.7rem] font-medium text-[hsl(var(--accent-foreground))] disabled:opacity-40"
                >
                  <Check className="h-3 w-3" />
                  <span>Apply SVG</span>
                </button>
              </div>
            </div>
            <textarea
              value={draftSvg}
              onChange={(e) => setDraftSvg(e.target.value)}
              spellCheck={false}
              aria-label="Editable SVG source"
              className="overlay-scroll min-h-[260px] flex-1 resize-none bg-transparent p-3.5 font-mono text-[0.75rem] leading-relaxed text-ink outline-none"
            />
          </div>
        )}
      </div>

      {/* Quick refine strip */}
      <div className="flex flex-wrap items-center gap-1.5 border-t border-[hsl(var(--ink))]/[0.08] bg-[hsl(var(--card))] px-3.5 py-2.5">
        <MessageSquarePlus className="h-3.5 w-3.5 shrink-0 text-[hsl(var(--accent))]" />
        {QUICK_REFINES.map((chip) => (
          <button
            key={chip.label}
            type="button"
            onClick={() => onAskOcita?.(`${chip.prompt}"${artifact?.title || 'this graphic'}"`)}
            className="rounded-md border border-[hsl(var(--ink))]/[0.09] bg-[hsl(var(--surface-2))] px-2.5 py-1 text-[0.72rem] text-soft transition-colors hover:border-[hsl(var(--accent))]/45 hover:text-ink"
          >
            {chip.label}
          </button>
        ))}
      </div>
    </div>
  )
}

export default ImageCanvasView

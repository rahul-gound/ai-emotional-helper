import React from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  BarChart3,
  Check,
  Clapperboard,
  Code2,
  Columns2,
  Copy,
  Download,
  Globe,
  Image as ImageIcon,
  Layers,
  ListChecks,
  Map,
  Maximize2,
  Minimize2,
  Presentation,
  RotateCcw,
  X,
} from 'lucide-react'
import { useAppStore } from '@/store/useAppStore.ts'
import { useChat } from '@/hooks/useChat.ts'
import {
  PresentationView,
  presentationToHtml,
  presentationToMarkdown,
} from '@/components/canvas/PresentationView.jsx'
import { QuizRunnerView, quizToMarkdown } from '@/components/canvas/QuizRunnerView.jsx'
import { VideoCanvasView } from '@/components/canvas/VideoCanvasView.jsx'
import { ImageCanvasView, imageToHtml, imageToMarkdown } from '@/components/canvas/ImageCanvasView.jsx'
import { FlashcardsView, flashcardsToMarkdown } from '@/components/canvas/FlashcardsView.jsx'
import { RoadmapView, roadmapToMarkdown } from '@/components/canvas/RoadmapView.jsx'
import { ChartCanvasView, chartToMarkdown } from '@/components/canvas/ChartCanvasView.jsx'
import { SandboxCanvasView, sandboxToMarkdown } from '@/components/canvas/SandboxCanvasView.jsx'
import { BrowserCanvasView, browserToHtml, browserToMarkdown } from '@/components/canvas/BrowserCanvasView.jsx'
import { videoToHtml, videoToMarkdown } from '@/lib/videoRuntime.js'
import { EASE_DRAWER } from '@/lib/motion.ts'
import { cn } from '@/lib/utils'

function triggerDownload(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

const ARTIFACT_META = {
  presentation: { label: 'Slides', icon: Presentation, ext: '.html' },
  video: { label: 'Video', icon: Clapperboard, ext: '.html' },
  image: { label: 'Image', icon: ImageIcon, ext: '.svg' },
  flashcards: { label: 'Cards', icon: Layers, ext: '.md' },
  roadmap: { label: 'Roadmap', icon: Map, ext: '.md' },
  chart: { label: 'Chart', icon: BarChart3, ext: '.md' },
  sandbox: { label: 'Sandbox', icon: Code2, ext: '.html' },
  browser: { label: 'Browser', icon: Globe, ext: '.html' },
  quiz: { label: 'Quiz', icon: ListChecks, ext: '.md' },
}

function buildDiffSummary(left, right) {
  if (!left || !right) return ''
  const parts = []
  if (left.type !== right.type) {
    parts.push(`${left.type} ↔ ${right.type}`)
  } else if (left.type === 'presentation') {
    const l = left.slides?.length || 0
    const r = right.slides?.length || 0
    if (l !== r) parts.push(`Slides: ${l} → ${r}`)
    const lTitles = new Set((left.slides || []).map((s) => s.title))
    const added = (right.slides || []).filter((s) => !lTitles.has(s.title)).length
    if (added > 0) parts.push(`${added} updated/new slide${added === 1 ? '' : 's'}`)
  } else if (left.type === 'video') {
    const l = left.scenes?.length || 0
    const r = right.scenes?.length || 0
    if (l !== r) parts.push(`Scenes: ${l} → ${r}`)
    if (left.code !== right.code) parts.push('Animation code updated')
  } else if (left.type === 'image') {
    if (left.svg !== right.svg) parts.push('SVG markup updated')
  } else if (left.type === 'flashcards') {
    parts.push(`Cards: ${left.cards?.length || 0} → ${right.cards?.length || 0}`)
  } else if (left.type === 'roadmap') {
    const lM = (left.phases || []).reduce((a, p) => a + (p.milestones?.length || 0), 0)
    const rM = (right.phases || []).reduce((a, p) => a + (p.milestones?.length || 0), 0)
    parts.push(`Milestones: ${lM} → ${rM}`)
  } else if (left.type === 'sandbox') {
    if (left.code !== right.code) parts.push('HTML/JS source updated')
  }
  if (left.title !== right.title) parts.push(`Title changed`)
  return parts.length ? parts.join(' · ') : 'Side-by-side live comparison'
}

function renderArtifactBody(artifact, { onAskOcita, onSendResultsToOcita }) {
  if (!artifact) return null
  switch (artifact.type) {
    case 'presentation':
      return <PresentationView artifact={artifact} onAskOcita={onAskOcita} />
    case 'video':
      return <VideoCanvasView artifact={artifact} onAskOcita={onAskOcita} />
    case 'image':
      return <ImageCanvasView artifact={artifact} onAskOcita={onAskOcita} />
    case 'flashcards':
      return <FlashcardsView artifact={artifact} />
    case 'roadmap':
      return <RoadmapView artifact={artifact} />
    case 'chart':
      return <ChartCanvasView artifact={artifact} />
    case 'sandbox':
      return <SandboxCanvasView artifact={artifact} />
    case 'browser':
      return <BrowserCanvasView artifact={artifact} onAskOcita={onAskOcita} />
    default:
      return <QuizRunnerView artifact={artifact} onSendResultsToOcita={onSendResultsToOcita} />
  }
}

export function CanvasPanel() {
  const session = useAppStore((s) => s.sessions.find((x) => x.id === s.activeId))
  const canvasOpen = useAppStore((s) => s.canvasOpen)
  const activeCanvasId = useAppStore((s) => s.activeCanvasId)
  const canvasExpanded = useAppStore((s) => s.canvasExpanded)
  const canvasDiffOpen = useAppStore((s) => s.canvasDiffOpen)
  const canvasDiffLeftId = useAppStore((s) => s.canvasDiffLeftId)
  const openCanvas = useAppStore((s) => s.openCanvas)
  const openCanvasDiff = useAppStore((s) => s.openCanvasDiff)
  const closeCanvasDiff = useAppStore((s) => s.closeCanvasDiff)
  const closeCanvas = useAppStore((s) => s.closeCanvas)
  const toggleCanvasExpanded = useAppStore((s) => s.toggleCanvasExpanded)
  const setDraft = useAppStore((s) => s.setDraft)
  const { send, retry } = useChat()
  const [copied, setCopied] = React.useState(false)

  const artifacts = React.useMemo(
    () =>
      (session?.messages ?? [])
        .map((m) => m.artifact)
        .filter(Boolean),
    [session?.messages]
  )

  const activeArtifact =
    artifacts.find((a) => a.id === activeCanvasId) ?? artifacts[artifacts.length - 1] ?? null
  const leftArtifact = React.useMemo(() => {
    if (!canvasDiffOpen || artifacts.length < 2) return null
    const explicit = artifacts.find((a) => a.id === canvasDiffLeftId)
    if (explicit && explicit.id !== activeArtifact?.id) return explicit
    return [...artifacts].reverse().find((a) => a.id !== activeArtifact?.id) ?? artifacts[0] ?? null
  }, [canvasDiffOpen, canvasDiffLeftId, artifacts, activeArtifact?.id])

  const activeArtifactMessageId = activeArtifact
    ? session?.messages?.find((m) => m.artifact?.id === activeArtifact.id)?.id
    : undefined

  const activeMeta = ARTIFACT_META[activeArtifact?.type] || ARTIFACT_META.quiz
  const ActiveIcon = activeMeta.icon
  const askOcita = (prefix) => {
    setDraft(prefix)
    document.getElementById('ocita-composer')?.focus()
  }

  const copyMarkdown = async () => {
    if (!activeArtifact) return
    const md =
      activeArtifact.type === 'presentation'
        ? presentationToMarkdown(activeArtifact)
        : activeArtifact.type === 'video'
          ? videoToMarkdown(activeArtifact)
          : activeArtifact.type === 'image'
            ? imageToMarkdown(activeArtifact)
            : activeArtifact.type === 'flashcards'
              ? flashcardsToMarkdown(activeArtifact)
              : activeArtifact.type === 'roadmap'
                ? roadmapToMarkdown(activeArtifact)
                : activeArtifact.type === 'chart'
                  ? chartToMarkdown(activeArtifact)
                  : activeArtifact.type === 'sandbox'
                    ? sandboxToMarkdown(activeArtifact)
                    : activeArtifact.type === 'browser'
                      ? browserToMarkdown(activeArtifact)
                      : quizToMarkdown(activeArtifact)
    try {
      await navigator.clipboard.writeText(md)
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    } catch {
      /* ignore clipboard block */
    }
  }

  const downloadArtifact = () => {
    if (!activeArtifact) return
    const slug = (activeArtifact.title || activeArtifact.type)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40)

    if (activeArtifact.type === 'presentation') {
      triggerDownload(
        `${slug || 'presentation'}.html`,
        presentationToHtml(activeArtifact),
        'text/html;charset=utf-8'
      )
    } else if (activeArtifact.type === 'video') {
      triggerDownload(
        `${slug || 'explainer-video'}.html`,
        videoToHtml(activeArtifact),
        'text/html;charset=utf-8'
      )
    } else if (activeArtifact.type === 'image') {
      triggerDownload(
        `${slug || 'graphic'}.svg`,
        activeArtifact.svg || imageToHtml(activeArtifact),
        activeArtifact.svg ? 'image/svg+xml;charset=utf-8' : 'text/html;charset=utf-8'
      )
    } else if (activeArtifact.type === 'sandbox') {
      triggerDownload(
        `${slug || 'sandbox'}.html`,
        activeArtifact.code || '',
        'text/html;charset=utf-8'
      )
    } else if (activeArtifact.type === 'flashcards') {
      triggerDownload(
        `${slug || 'flashcards'}.md`,
        flashcardsToMarkdown(activeArtifact),
        'text/markdown;charset=utf-8'
      )
    } else if (activeArtifact.type === 'roadmap') {
      triggerDownload(
        `${slug || 'roadmap'}.md`,
        roadmapToMarkdown(activeArtifact),
        'text/markdown;charset=utf-8'
      )
    } else if (activeArtifact.type === 'chart') {
      triggerDownload(
        `${slug || 'chart'}.md`,
        chartToMarkdown(activeArtifact),
        'text/markdown;charset=utf-8'
      )
    } else if (activeArtifact.type === 'browser') {
      triggerDownload(
        `${slug || 'browser-capture'}.html`,
        browserToHtml(activeArtifact),
        'text/html;charset=utf-8'
      )
    } else {
      triggerDownload(
        `${slug || 'quiz'}.md`,
        quizToMarkdown(activeArtifact),
        'text/markdown;charset=utf-8'
      )
    }
  }

  return (
    <AnimatePresence>
      {canvasOpen && activeArtifact && (
        <motion.aside
          initial={{ opacity: 0, x: 32 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: 32 }}
          transition={{ duration: 0.28, ease: EASE_DRAWER }}
          aria-label="Study and Presentation Canvas"
          className={cn(
            'fixed inset-0 z-40 flex h-full flex-col border-l border-[hsl(var(--ink))]/[0.09] bg-[hsl(var(--card))] md:static md:z-20 md:shrink-0',
            canvasDiffOpen && leftArtifact
              ? 'md:w-[76%] lg:w-[74%]'
              : canvasExpanded
                ? 'md:w-[68%] lg:w-[66%]'
                : 'md:w-[54%] lg:w-[54%] lg:max-w-[780px]'
          )}
        >
          {/* Canvas Top Bar */}
          <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-[hsl(var(--ink))]/[0.08] px-4 pt-[env(safe-area-inset-top)]">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="inline-flex h-7 items-center gap-1.5 rounded-md border border-[hsl(var(--accent))]/25 bg-[hsl(var(--accent))]/10 px-2 text-[0.75rem] font-medium text-[hsl(var(--accent))]">
                {canvasDiffOpen && leftArtifact ? (
                  <>
                    <Columns2 className="h-3.5 w-3.5" strokeWidth={1.7} />
                    <span>Side-by-side</span>
                  </>
                ) : (
                  <>
                    <ActiveIcon className="h-3.5 w-3.5" strokeWidth={1.7} />
                    <span>{activeMeta.label}</span>
                  </>
                )}
              </span>
              <h2 className="truncate text-[0.9375rem] font-medium text-ink">
                {canvasDiffOpen && leftArtifact
                  ? `${leftArtifact.title}  vs  ${activeArtifact.title}`
                  : activeArtifact.title}
              </h2>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              {artifacts.length >= 2 && (
                <button
                  type="button"
                  onClick={() => {
                    if (canvasDiffOpen) {
                      closeCanvasDiff()
                    } else {
                      const prev = [...artifacts].reverse().find((a) => a.id !== activeArtifact.id)
                      if (prev) openCanvasDiff(prev.id, activeArtifact.id)
                    }
                  }}
                  title="Compare two artifacts side by side"
                  className={cn(
                    'inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-[0.72rem] font-medium transition-colors',
                    canvasDiffOpen
                      ? 'border-[hsl(var(--accent))]/45 bg-[hsl(var(--accent))]/14 text-[hsl(var(--accent))]'
                      : 'border-[hsl(var(--ink))]/[0.1] bg-[hsl(var(--surface-2))] text-soft hover:text-ink'
                  )}
                >
                  <Columns2 className="h-3.5 w-3.5" strokeWidth={1.6} />
                  <span className="hidden sm:inline">{canvasDiffOpen ? 'Exit diff' : 'Compare'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={copyMarkdown}
                title="Copy as Markdown"
                aria-label="Copy as Markdown"
                className="icon-btn h-8 w-8"
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-emerald-500" strokeWidth={1.7} />
                ) : (
                  <Copy className="h-3.5 w-3.5" strokeWidth={1.6} />
                )}
              </button>
              <button
                type="button"
                onClick={downloadArtifact}
                title="Download artifact"
                aria-label="Download artifact"
                className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-[0.72rem] font-medium text-soft transition-colors hover:bg-[hsl(var(--ink))]/[0.06] hover:text-ink"
              >
                <Download className="h-3.5 w-3.5" strokeWidth={1.6} />
                <span className="hidden sm:inline">{activeMeta.ext}</span>
              </button>
              <button
                type="button"
                onClick={toggleCanvasExpanded}
                title={canvasExpanded ? 'Restore canvas width' : 'Expand canvas'}
                aria-label={canvasExpanded ? 'Restore canvas width' : 'Expand canvas'}
                className="icon-btn hidden h-8 w-8 md:inline-flex"
              >
                {canvasExpanded ? (
                  <Minimize2 className="h-3.5 w-3.5" strokeWidth={1.6} />
                ) : (
                  <Maximize2 className="h-3.5 w-3.5" strokeWidth={1.6} />
                )}
              </button>
              <button
                type="button"
                onClick={closeCanvas}
                title="Close canvas"
                aria-label="Close canvas"
                className="icon-btn h-8 w-8"
              >
                <X className="h-4 w-4" strokeWidth={1.7} />
              </button>
            </div>
          </div>

          {/* Multi-artifact switcher when not in diff mode */}
          {!canvasDiffOpen && artifacts.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto border-b border-[hsl(var(--ink))]/[0.07] px-4 py-2">
              {artifacts.map((art) => {
                const meta = ARTIFACT_META[art.type] || ARTIFACT_META.quiz
                const Icon = meta.icon
                return (
                  <button
                    key={art.id}
                    type="button"
                    onClick={() => openCanvas(art.id)}
                    className={cn(
                      'inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1 text-[0.75rem] transition-colors',
                      art.id === activeArtifact.id
                        ? 'bg-[hsl(var(--ink))]/[0.09] font-medium text-ink'
                        : 'text-soft hover:bg-[hsl(var(--ink))]/[0.05] hover:text-ink'
                    )}
                  >
                    <Icon className="h-3 w-3" />
                    <span className="max-w-[140px] truncate">{art.title}</span>
                  </button>
                )
              })}
            </div>
          )}

          {/* Diff summary bar when comparing side by side */}
          {canvasDiffOpen && leftArtifact && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[hsl(var(--accent))]/25 bg-[hsl(var(--accent))]/[0.07] px-4 py-2 text-[0.75rem]">
              <span className="font-medium text-ink">
                {buildDiffSummary(leftArtifact, activeArtifact)}
              </span>
              <span className="text-muted-ink">
                Switch either pane below to compare presentations, videos, or diagrams live.
              </span>
            </div>
          )}

          {/* Partial checkpoint notice when API interrupted mid-generation */}
          {!canvasDiffOpen && activeArtifact?.incomplete && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[hsl(var(--lamp))]/25 bg-[hsl(var(--lamp))]/[0.08] px-4 py-2 text-[0.75rem]">
              <span className="text-ink">
                Saved partial progress before the connection dropped — resume without restarting.
              </span>
              {activeArtifactMessageId && (
                <button
                  type="button"
                  onClick={() => retry(activeArtifactMessageId)}
                  className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-[hsl(var(--accent))]/40 bg-[hsl(var(--card))] px-2.5 text-[0.72rem] font-medium text-ink transition-colors hover:border-[hsl(var(--accent))]"
                >
                  <RotateCcw className="h-3 w-3 text-[hsl(var(--accent))]" strokeWidth={1.7} />
                  <span>Continue from checkpoint</span>
                </button>
              )}
            </div>
          )}

          {/* Body: Single studio OR 2-part Side-by-Side Comparison */}
          {canvasDiffOpen && leftArtifact ? (
            <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-[hsl(var(--ink))]/[0.1] lg:grid-cols-2 lg:divide-x lg:divide-y-0">
              <div className="flex min-h-0 flex-col">
                <div className="flex items-center justify-between gap-2 border-b border-[hsl(var(--ink))]/[0.07] bg-[hsl(var(--surface-2))] px-3 py-1.5">
                  <span className="text-[0.6875rem] font-semibold uppercase tracking-wide text-muted-ink">
                    Previous / Left
                  </span>
                  <select
                    aria-label="Select left artifact to compare"
                    value={leftArtifact.id}
                    onChange={(e) => openCanvasDiff(e.target.value, activeArtifact.id)}
                    className="max-w-[200px] truncate rounded border border-[hsl(var(--ink))]/[0.12] bg-[hsl(var(--card))] px-2 py-0.5 text-[0.72rem] text-ink"
                  >
                    {artifacts.map((a) => (
                      <option key={a.id} value={a.id}>
                        [{ARTIFACT_META[a.type]?.label || a.type}] {a.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="min-h-0 flex-1">
                  {renderArtifactBody(leftArtifact, {
                    onAskOcita: askOcita,
                    onSendResultsToOcita: (msg) => send(msg),
                  })}
                </div>
              </div>

              <div className="flex min-h-0 flex-col">
                <div className="flex items-center justify-between gap-2 border-b border-[hsl(var(--ink))]/[0.07] bg-[hsl(var(--accent))]/[0.06] px-3 py-1.5">
                  <span className="text-[0.6875rem] font-semibold uppercase tracking-wide text-[hsl(var(--accent))]">
                    Updated / Right
                  </span>
                  <select
                    aria-label="Select right artifact to compare"
                    value={activeArtifact.id}
                    onChange={(e) => openCanvasDiff(leftArtifact.id, e.target.value)}
                    className="max-w-[200px] truncate rounded border border-[hsl(var(--ink))]/[0.12] bg-[hsl(var(--card))] px-2 py-0.5 text-[0.72rem] text-ink"
                  >
                    {artifacts.map((a) => (
                      <option key={a.id} value={a.id}>
                        [{ARTIFACT_META[a.type]?.label || a.type}] {a.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="min-h-0 flex-1">
                  {renderArtifactBody(activeArtifact, {
                    onAskOcita: askOcita,
                    onSendResultsToOcita: (msg) => send(msg),
                  })}
                </div>
              </div>
            </div>
          ) : (
            <div className="min-h-0 flex-1">
              {renderArtifactBody(activeArtifact, {
                onAskOcita: askOcita,
                onSendResultsToOcita: (msg) => send(msg),
              })}
            </div>
          )}
        </motion.aside>
      )}
    </AnimatePresence>
  )
}

export default CanvasPanel

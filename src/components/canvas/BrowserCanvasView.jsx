import React from 'react'
import {
  ArrowRight,
  ArrowDown,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Keyboard,
  Loader2,
  Lock,
  MousePointerClick,
  PauseCircle,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react'
import { sendBrowserCommand } from '@/services/api.ts'
import { useAppStore } from '@/store/useAppStore.ts'
import { cn } from '@/lib/utils'

const QUICK_SITES = ['ferasetu.com', 'hackclub.com', 'en.wikipedia.org']

export function browserToMarkdown(artifact) {
  const lines = [`# ${artifact?.title || 'Live Browser Session'}`, '']
  if (artifact?.currentUrl) lines.push(`URL: ${artifact.currentUrl}`, '')
  if (artifact?.summary) lines.push('## Summary', '', artifact.summary, '')
  if (Array.isArray(artifact?.steps) && artifact.steps.length > 0) {
    lines.push('## Agent Steps', '')
    artifact.steps.forEach((st, i) => {
      lines.push(`${i + 1}. **${st.action}** — ${st.target}${st.detail ? `: ${st.detail}` : ''}`)
    })
    lines.push('')
  }
  return lines.join('\n')
}

export function browserToHtml(artifact) {
  const esc = (s = '') =>
    String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><title>${esc(artifact?.title || 'Browser Capture')}</title>
<style>body{font-family:system-ui,sans-serif;max-width:860px;margin:40px auto;padding:0 20px;line-height:1.6;color:#141c2b;background:#faf8f3;}
.url{font-family:monospace;font-size:13px;color:#2563eb;word-break:break-all;} .card{background:#fff;border:1px solid #e5e0d4;border-radius:12px;padding:20px;margin-top:16px;}</style>
</head>
<body>
<h1>${esc(artifact?.title || 'Browser Session')}</h1>
${artifact?.currentUrl ? `<p class="url">${esc(artifact.currentUrl)}</p>` : ''}
<div class="card">${esc(artifact?.summary || '')}</div>
</body></html>`
}

export function BrowserCanvasView({ artifact, onAskOcita }) {
  const activeSessionId = useAppStore((s) => s.activeId)
  const updateArtifact = useAppStore((s) => s.updateArtifact)

  const [addressInput, setAddressInput] = React.useState(artifact?.currentUrl || '')
  const [goalInput, setGoalInput] = React.useState('')
  const [typeText, setTypeText] = React.useState('')
  const [maskInput, setMaskInput] = React.useState(false)
  const [selectedInputEl, setSelectedInputEl] = React.useState(null)
  const [clickPulse, setClickPulse] = React.useState(null)
  const [loading, setLoading] = React.useState(false)
  const [cmdError, setCmdError] = React.useState('')
  const [viewMode, setViewMode] = React.useState('viewport') // 'viewport' | 'steps'

  React.useEffect(() => {
    setAddressInput(artifact?.currentUrl || '')
  }, [artifact?.id, artifact?.currentUrl])

  React.useEffect(() => {
    if (artifact?.status === 'awaiting_user_login' || artifact?.loginFormDetected) {
      setMaskInput(true)
    }
  }, [artifact?.status, artifact?.loginFormDetected])

  const steps = Array.isArray(artifact?.steps) ? artifact.steps : []
  const elements = Array.isArray(artifact?.elements) ? artifact.elements : []
  const pages = Array.isArray(artifact?.pages) ? artifact.pages : []
  const images = Array.isArray(artifact?.images) ? artifact.images : []
  const tabs =
    Array.isArray(artifact?.tabs) && artifact.tabs.length > 0
      ? artifact.tabs
      : [{ id: 'tab-1', url: artifact?.currentUrl || '', title: artifact?.title || 'New Tab', active: true }]

  const hasUrl = Boolean(artifact?.currentUrl)
  const isBusy = loading || artifact?.status === 'navigating' || artifact?.status === 'routing'
  const isPausedLogin = artifact?.status === 'awaiting_user_login'
  const runnerConnected = Boolean(artifact?.runnerConnected)
  const vpW = artifact?.viewport?.width || 1280
  const vpH = artifact?.viewport?.height || 800

  const runCmd = async (payload) => {
    setLoading(true)
    setCmdError('')
    try {
      const updated = await sendBrowserCommand({
        ...payload,
        sessionId: activeSessionId || 'default',
        artifactId: artifact?.id,
        steps,
      })
      if (!updated) {
        setCmdError(
          runnerConnected
            ? 'The browser runner did not respond. Check that browser-runner is running and reachable.'
            : 'Live browser runner is not connected. Deploy browser-runner/ and set BROWSER_RUNNER_URL.'
        )
        return
      }
      if (activeSessionId && artifact?.id) {
        updateArtifact(activeSessionId, artifact.id, {
          ...updated,
          id: artifact.id,
        })
      }
    } catch {
      setCmdError('Browser action failed. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  const handleViewportClick = (e) => {
    if (!runnerConnected || isBusy) return
    const rect = e.currentTarget.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    const rx = (e.clientX - rect.left) / rect.width
    const ry = (e.clientY - rect.top) / rect.height
    const x = Math.max(1, Math.min(vpW - 1, Math.round(rx * vpW)))
    const y = Math.max(1, Math.min(vpH - 1, Math.round(ry * vpH)))
    setClickPulse({ leftPct: rx * 100, topPct: ry * 100, key: Date.now() })
    setSelectedInputEl(null)
    runCmd({ command: 'click_coords', x, y })
  }

  const handleTypeSubmit = (submit = false) => {
    if (!typeText && !submit) return
    const val = typeText
    setTypeText('')
    runCmd({
      command: 'type',
      text: val,
      submit,
      replace: false,
      rect: selectedInputEl?.rect || null,
      index: Number.isInteger(selectedInputEl?.index) ? selectedInputEl.index : null,
    })
  }

  const inputElements = elements.filter((el) => el.tag === 'input')
  const actionElements = elements.filter((el) => el.tag !== 'input')

  return (
    <div className="flex h-full flex-col bg-[hsl(var(--surface-2))]/35">
      {/* Multi-Tab Strip */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-[hsl(var(--border))] bg-[hsl(var(--surface-2))] px-2.5 pt-2 pb-1.5">
        {tabs.map((tab) => {
          const isActive = tab.active || tab.id === artifact?.activeTabId
          return (
            <div
              key={tab.id}
              className={cn(
                'group flex h-8 max-w-[190px] min-w-[105px] shrink-0 items-center gap-1.5 rounded-t-md border px-2.5 text-[0.75rem] transition-colors',
                isActive
                  ? 'border-[hsl(var(--border))] bg-[hsl(var(--card))] font-medium text-ink shadow-soft'
                  : 'border-transparent bg-transparent text-soft hover:bg-[hsl(var(--card))]/55 hover:text-ink'
              )}
            >
              <button
                type="button"
                onClick={() => !isActive && runnerConnected && runCmd({ command: 'switch_tab', tabId: tab.id })}
                className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
              >
                <Globe className="h-3 w-3 shrink-0 text-[hsl(var(--accent))]" />
                <span className="truncate">{tab.title || tab.url || 'New Tab'}</span>
              </button>
              {tabs.length > 1 && runnerConnected && (
                <button
                  type="button"
                  onClick={() => runCmd({ command: 'close_tab', tabId: tab.id })}
                  aria-label={`Close tab ${tab.title || 'New Tab'}`}
                  className="flex h-4 w-4 shrink-0 items-center justify-center rounded-sm text-muted-ink opacity-70 hover:bg-[hsl(var(--ink))]/10 hover:text-ink hover:opacity-100"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          )
        })}

        <button
          type="button"
          disabled={loading}
          onClick={() => runCmd({ command: 'new_tab', url: '' })}
          title="Open new tab"
          aria-label="Open new tab"
          className="ml-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-soft transition-colors hover:bg-[hsl(var(--card))] hover:text-ink disabled:opacity-40"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>

        <div className="ml-auto flex shrink-0 items-center pl-2">
          <span
            role="status"
            aria-live="polite"
            aria-atomic="true"
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[0.68rem] font-medium',
              runnerConnected
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                : 'border-[hsl(var(--border))] bg-[hsl(var(--card))] text-muted-ink'
            )}
          >
            <span
              className={cn(
                'h-1.5 w-1.5 rounded-full',
                runnerConnected ? 'bg-emerald-500' : 'bg-[hsl(var(--lamp))]'
              )}
            />
            <span>{runnerConnected ? 'Live Chrome' : 'Reader Mode'}</span>
          </span>
        </div>
      </div>

      {/* Browser Address & Navigation Toolbar */}
      <div className="space-y-2 border-b border-[hsl(var(--border))] bg-[hsl(var(--card))] px-3 py-2.5">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (goalInput.trim()) {
              runCmd({ command: 'auto_step', url: addressInput, goal: goalInput.trim() })
            } else {
              runCmd({ command: 'navigate', url: addressInput })
            }
          }}
          className="flex items-center gap-1.5"
        >
          <button
            type="button"
            disabled={loading || !runnerConnected}
            onClick={() => runCmd({ command: 'history', direction: 'back' })}
            title="Back"
            aria-label="Back"
            className="icon-btn h-8 w-8 disabled:opacity-35"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            disabled={loading || !runnerConnected}
            onClick={() => runCmd({ command: 'history', direction: 'forward' })}
            title="Forward"
            aria-label="Forward"
            className="icon-btn h-8 w-8 disabled:opacity-35"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <button
            type="button"
            disabled={loading || (!hasUrl && !runnerConnected)}
            onClick={() =>
              runnerConnected
                ? runCmd({ command: 'history', direction: 'reload' })
                : runCmd({ command: 'navigate', url: artifact?.currentUrl || addressInput })
            }
            title="Reload page"
            aria-label="Reload page"
            className="icon-btn h-8 w-8 disabled:opacity-35"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', isBusy && 'animate-spin')} />
          </button>

          <div className="flex min-w-0 flex-1 items-center gap-2 rounded-md border border-[hsl(var(--border))] bg-[hsl(var(--surface-2))] px-2.5 py-1.5 focus-within:border-[hsl(var(--accent))] focus-within:ring-2 focus-within:ring-[hsl(var(--ring))]/20">
            {isBusy ? (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[hsl(var(--accent))]" />
            ) : hasUrl ? (
              <Lock className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
            ) : (
              <Globe className="h-3.5 w-3.5 shrink-0 text-soft" />
            )}
            <input
              type="text"
              value={addressInput}
              onChange={(e) => setAddressInput(e.target.value)}
              placeholder="Enter URL (e.g. ferasetu.com)..."
              aria-label="Browser URL"
              className="min-w-0 flex-1 bg-transparent font-mono text-[0.78rem] text-ink outline-none placeholder:text-muted-ink"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md bg-[hsl(var(--accent))] px-3 text-[0.78rem] font-medium text-[hsl(var(--accent-foreground))] transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            <span>Go</span>
            <ArrowRight className="h-3 w-3" />
          </button>

          {hasUrl && (
            <a
              href={artifact.currentUrl}
              target="_blank"
              rel="noopener noreferrer"
              title="Open in your real browser tab"
              aria-label="Open in external tab"
              className="icon-btn inline-flex h-8 w-8 items-center justify-center"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
        </form>

        {/* Gemini Decision 1/2 Command Bar + View Mode Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md border border-[hsl(var(--border))] bg-[hsl(var(--surface-2))]/70 px-2.5 py-1">
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-[hsl(var(--accent))]" />
            <input
              type="text"
              value={goalInput}
              onChange={(e) => setGoalInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && goalInput.trim()) {
                  e.preventDefault()
                  runCmd({ command: 'auto_step', url: addressInput, goal: goalInput.trim() })
                }
              }}
              placeholder="Agent goal (e.g. Click login)"
              aria-label="Agent action goal"
              className="min-w-0 flex-1 bg-transparent text-[0.76rem] text-ink outline-none placeholder:text-muted-ink"
            />
            <button
              type="button"
              disabled={loading || !goalInput.trim()}
              onClick={() => runCmd({ command: 'auto_step', url: addressInput, goal: goalInput.trim() })}
              className="rounded-sm bg-[hsl(var(--accent))]/14 px-2 py-0.5 text-[0.7rem] font-medium text-[hsl(var(--accent))] transition-colors hover:bg-[hsl(var(--accent))]/22 disabled:opacity-40"
            >
              Step
            </button>
          </div>

          <div className="flex shrink-0 items-center rounded-md border border-[hsl(var(--border))] bg-[hsl(var(--surface-2))] p-0.5 text-[0.75rem]">
            <button
              type="button"
              onClick={() => setViewMode('viewport')}
              className={cn(
                'rounded-sm px-2.5 py-0.5 transition-colors',
                viewMode === 'viewport' ? 'bg-[hsl(var(--card))] font-medium text-ink shadow-soft' : 'text-soft'
              )}
            >
              Viewport
            </button>
            <button
              type="button"
              onClick={() => setViewMode('steps')}
              className={cn(
                'rounded-sm px-2.5 py-0.5 transition-colors',
                viewMode === 'steps' ? 'bg-[hsl(var(--card))] font-medium text-ink shadow-soft' : 'text-soft'
              )}
            >
              Decision Trace ({steps.length})
            </button>
          </div>
        </div>
      </div>

      {cmdError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 border-b border-rose-400/30 bg-rose-500/10 px-4 py-2 text-[0.78rem] text-ink"
        >
          <span>{cmdError}</span>
          <button
            type="button"
            onClick={() => setCmdError('')}
            className="shrink-0 rounded px-2 py-0.5 text-[0.72rem] font-medium hover:bg-[hsl(var(--ink))]/10"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Paused on Login Handoff Banner */}
      {(isPausedLogin || artifact?.loginFormDetected) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[hsl(var(--lamp))]/30 bg-[hsl(var(--lamp))]/10 px-4 py-2.5">
          <div className="flex items-center gap-2 text-[0.8125rem] text-ink">
            <PauseCircle className="h-4 w-4 shrink-0 text-[hsl(var(--lamp))]" />
            <span>
              <strong>Paused on login form.</strong> Click an input on the screen or pick a field below to type your
              credentials safely (never sent to chat LLM).
            </span>
          </div>
          <span className="inline-flex items-center gap-1 rounded-sm bg-[hsl(var(--card))] px-2 py-0.5 text-[0.7rem] text-soft">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
            <span>Direct Chrome handoff</span>
          </span>
        </div>
      )}

      {/* Main Browser Viewport / Action Trace */}
      <div className="min-h-0 flex-1 overflow-y-auto p-4 md:p-5">
        {viewMode === 'steps' ? (
          <div className="space-y-2.5">
            {steps.map((st, idx) => (
              <div
                key={st.id || idx}
                className="flex items-start gap-3 rounded-lg border border-[hsl(var(--border))] bg-[hsl(var(--card))] p-3"
              >
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[hsl(var(--accent))]/14 font-mono text-[0.68rem] font-semibold text-[hsl(var(--accent))]">
                  {idx + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[0.8rem] font-semibold text-ink">{st.action}</span>
                    <span className="truncate font-mono text-[0.74rem] text-soft">{st.target}</span>
                    {st.router && (
                      <span className="rounded-sm border border-[hsl(var(--accent))]/25 bg-[hsl(var(--accent))]/10 px-1.5 py-0.5 font-mono text-[0.65rem] text-[hsl(var(--accent))]">
                        {st.router}
                      </span>
                    )}
                  </div>
                  {st.detail && <p className="mt-1 text-[0.78rem] text-soft">{st.detail}</p>}
                </div>
                {st.status === 'ok' && <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />}
                {st.status === 'paused' && <PauseCircle className="h-4 w-4 shrink-0 text-[hsl(var(--lamp))]" />}
                {st.status === 'running' && <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[hsl(var(--accent))]" />}
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-4">
            {/* Compact live step strip */}
            {steps.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {steps.slice(-5).map((st, i) => (
                  <span
                    key={st.id || i}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[hsl(var(--border))] bg-[hsl(var(--card))] px-2.5 py-1 text-[0.72rem] text-soft"
                  >
                    <span className="font-mono font-semibold text-[hsl(var(--accent))]">{i + 1}</span>
                    <span className="font-medium text-ink">{st.action}</span>
                    {st.router && <span className="font-mono text-[0.66rem] text-muted-ink">· {st.router}</span>}
                  </span>
                ))}
              </div>
            )}

            {/* Live Clickable Screenshot Viewport when Chromium Runner is streaming */}
            {artifact?.screenshotDataUrl && (
              <div className="space-y-2.5">
                <div className="relative overflow-hidden rounded-lg border border-[hsl(var(--border))] bg-[hsl(var(--card))] shadow-soft">
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={handleViewportClick}
                    aria-label="Live Chromium viewport — click anywhere to interact"
                    className={cn(
                      'relative block w-full select-none overflow-hidden',
                      runnerConnected ? 'cursor-crosshair' : 'cursor-default'
                    )}
                  >
                    <img
                      src={artifact.screenshotDataUrl}
                      alt={`Live view of ${artifact.currentUrl || 'Chrome'}`}
                      className="block w-full object-contain"
                      draggable={false}
                    />
                    {clickPulse && (
                      <span
                        key={clickPulse.key}
                        style={{ left: `${clickPulse.leftPct}%`, top: `${clickPulse.topPct}%` }}
                        className="pointer-events-none absolute -ml-2.5 -mt-2.5 h-5 w-5 rounded-full border-2 border-[hsl(var(--accent))] bg-[hsl(var(--accent))]/25 animate-ping"
                      />
                    )}
                  </div>

                  {/* Direct Keyboard & Scroll Bar under live screenshot */}
                  {runnerConnected && (
                    <div className="flex flex-wrap items-center gap-2 border-t border-[hsl(var(--border))] bg-[hsl(var(--surface-2))] px-3 py-2">
                      {inputElements.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1">
                          {inputElements.slice(0, 4).map((inp, i) => {
                            const activeInp = selectedInputEl?.index === inp.index
                            return (
                              <button
                                key={`${inp.label}-${i}`}
                                type="button"
                                onClick={() => {
                                  setSelectedInputEl(inp)
                                  setMaskInput(inp.inputType === 'password')
                                }}
                                className={cn(
                                  'inline-flex items-center gap-1 rounded-sm border px-2 py-1 text-[0.72rem] transition-colors',
                                  activeInp
                                    ? 'border-[hsl(var(--accent))] bg-[hsl(var(--accent))]/14 font-medium text-ink'
                                    : 'border-[hsl(var(--border))] bg-[hsl(var(--card))] text-soft hover:text-ink'
                                )}
                              >
                                {inp.inputType === 'password' ? (
                                  <KeyRound className="h-3 w-3 text-[hsl(var(--lamp))]" />
                                ) : (
                                  <Keyboard className="h-3 w-3" />
                                )}
                                <span className="max-w-[110px] truncate">{inp.label}</span>
                              </button>
                            )
                          })}
                        </div>
                      )}

                      <form
                        onSubmit={(e) => {
                          e.preventDefault()
                          handleTypeSubmit(true)
                        }}
                        className="flex min-w-[200px] flex-1 items-center gap-1.5"
                      >
                        <input
                          type={maskInput ? 'password' : 'text'}
                          value={typeText}
                          onChange={(e) => setTypeText(e.target.value)}
                          placeholder={
                            selectedInputEl
                              ? `Type into ${selectedInputEl.label}...`
                              : 'Click a field on screen, then type here...'
                          }
                          aria-label="Type into browser field"
                          className="h-8 min-w-0 flex-1 rounded-md border border-[hsl(var(--border))] bg-[hsl(var(--card))] px-2.5 text-[0.8125rem] text-ink outline-none focus:border-[hsl(var(--accent))]"
                        />
                        <button
                          type="button"
                          onClick={() => setMaskInput((v) => !v)}
                          title={maskInput ? 'Show typed text' : 'Mask as password'}
                          aria-label="Toggle password masking"
                          className="icon-btn h-8 w-8"
                        >
                          {maskInput ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleTypeSubmit(false)}
                          disabled={!typeText || loading}
                          className="h-8 rounded-md border border-[hsl(var(--border))] bg-[hsl(var(--card))] px-2.5 text-[0.75rem] font-medium text-ink hover:bg-[hsl(var(--surface-2))] disabled:opacity-40"
                        >
                          Type
                        </button>
                        <button
                          type="submit"
                          disabled={!typeText || loading}
                          className="h-8 rounded-md bg-[hsl(var(--accent))] px-2.5 text-[0.75rem] font-medium text-[hsl(var(--accent-foreground))] disabled:opacity-40"
                        >
                          Submit
                        </button>
                      </form>

                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => runCmd({ command: 'scroll', deltaY: 460 })}
                        title="Scroll page down"
                        aria-label="Scroll page down"
                        className="icon-btn h-8 w-8"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Empty / Ready starter bar */}
            {!hasUrl && (
              <div className="rounded-lg border border-[hsl(var(--border))] bg-[hsl(var(--card))] p-5">
                <p className="text-[0.9375rem] font-medium text-ink">Ocita Live Browser Ready</p>
                <p className="mt-1 text-[0.875rem] leading-relaxed text-soft">{artifact?.summary}</p>
                <div className="mt-4 flex flex-wrap gap-2">
                  {QUICK_SITES.map((site) => (
                    <button
                      key={site}
                      type="button"
                      onClick={() => runCmd({ command: 'auto_step', url: `https://${site}`, goal: `Open ${site} and explore` })}
                      className="inline-flex items-center gap-1.5 rounded-md border border-[hsl(var(--border))] bg-[hsl(var(--surface-2))] px-3 py-1.5 font-mono text-[0.78rem] text-ink transition-colors hover:border-[hsl(var(--accent))]/50"
                    >
                      <Globe className="h-3.5 w-3.5 text-[hsl(var(--accent))]" />
                      <span>{site}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Reader fallback / page details frame (shown when no live screenshot or below viewport) */}
            {hasUrl && (
              <div className="rounded-lg border border-[hsl(var(--border))] bg-[hsl(var(--card))] p-4 shadow-soft">
                <div className="flex items-start gap-3">
                  {artifact.faviconUrl && (
                    <img
                      src={`/api/media?url=${encodeURIComponent(artifact.faviconUrl)}`}
                      alt=""
                      className="mt-0.5 h-7 w-7 shrink-0 rounded-sm border border-[hsl(var(--border))] bg-white object-contain p-0.5"
                      onError={(e) => {
                        e.currentTarget.style.display = 'none'
                      }}
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <h3 className="font-serif text-[1.1rem] font-medium leading-snug text-ink">
                      {artifact.title}
                    </h3>
                    <p className="mt-0.5 truncate font-mono text-[0.74rem] text-[hsl(var(--accent))]">
                      {artifact.currentUrl}
                    </p>
                  </div>
                </div>

                {!runnerConnected && (
                  <p className="mt-3 rounded-md border border-[hsl(var(--border))] bg-[hsl(var(--surface-2))] px-3 py-2 text-[0.78rem] text-soft">
                    Running in <strong>SPA Reader mode</strong> (no VPS Chromium runner connected yet). Deploy{' '}
                    <code className="font-mono">browser-runner/</code> and set{' '}
                    <code className="font-mono">BROWSER_RUNNER_URL</code> for live screenshots, clicking Login buttons,
                    and direct credential typing.
                  </p>
                )}

                {images.length > 0 && (
                  <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
                    {images.slice(0, 2).map((im, i) => (
                      <div
                        key={im.url || i}
                        className="overflow-hidden rounded-md border border-[hsl(var(--border))] bg-[hsl(var(--surface-2))]"
                      >
                        <img
                          src={`/api/media?url=${encodeURIComponent(im.url)}`}
                          alt={im.title || artifact.title}
                          className="h-32 w-full object-cover"
                          onError={(e) => {
                            e.currentTarget.parentElement.style.display = 'none'
                          }}
                        />
                      </div>
                    ))}
                  </div>
                )}

                <div className="mt-3 border-t border-[hsl(var(--border))] pt-3">
                  <p className="text-[0.84rem] leading-relaxed text-ink/90 whitespace-pre-line">
                    {artifact.summary}
                  </p>
                </div>

                {pages.length > 1 && (
                  <div className="mt-3 space-y-2 border-t border-[hsl(var(--border))] pt-3">
                    <p className="text-[0.75rem] font-medium text-soft">History ({pages.length})</p>
                    <div className="flex flex-wrap gap-1.5">
                      {pages.map((p, idx) => (
                        <button
                          key={`${p.url}-${idx}`}
                          type="button"
                          onClick={() => runCmd({ command: 'navigate', url: p.url })}
                          className="rounded-sm border border-[hsl(var(--border))] bg-[hsl(var(--surface-2))] px-2.5 py-1 text-[0.75rem] text-ink hover:border-[hsl(var(--accent))]/40"
                        >
                          {p.title || p.url}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Quick Click Buttons & Links */}
            {actionElements.length > 0 && (
              <div className="rounded-lg border border-[hsl(var(--border))] bg-[hsl(var(--card))] p-4">
                <div className="mb-2.5 flex items-center gap-1.5 text-[0.78rem] font-medium text-soft">
                  <MousePointerClick className="h-3.5 w-3.5 text-[hsl(var(--accent))]" />
                  <span>Interactive buttons & links ({actionElements.length})</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {actionElements.slice(0, 12).map((el, i) => (
                    <button
                      key={`${el.label}-${i}`}
                      type="button"
                      disabled={loading}
                      onClick={() =>
                        runnerConnected
                          ? runCmd({
                              command: 'click_element',
                              rect: el.rect,
                              index: Number.isInteger(el.index) ? el.index : null,
                              url: el.url || artifact.currentUrl,
                              goal: el.label,
                            })
                          : runCmd({
                              command: 'navigate',
                              url: el.url || artifact.currentUrl,
                              goal: `Click ${el.label}`,
                            })
                      }
                      className="inline-flex items-center gap-1.5 rounded-md border border-[hsl(var(--border))] bg-[hsl(var(--surface-2))] px-2.5 py-1.5 text-[0.76rem] text-ink transition-colors hover:border-[hsl(var(--accent))]/50 hover:bg-[hsl(var(--accent))]/[0.06] disabled:opacity-50"
                    >
                      <span className="font-mono text-[0.68rem] text-muted-ink">[{i + 1}]</span>
                      <span className="max-w-[180px] truncate">{el.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom Ask Ocita footer */}
      {hasUrl && (
        <div className="flex items-center justify-between gap-2 border-t border-[hsl(var(--border))] bg-[hsl(var(--card))] px-4 py-2">
          <span className="truncate text-[0.75rem] text-soft">
            Ask Ocita to explain, click next, or turn this page into slides
          </span>
          <button
            type="button"
            onClick={() =>
              onAskOcita?.(
                `Using the page ${artifact.currentUrl}, make a presentation or explainer about what it does.`
              )
            }
            className="shrink-0 rounded-md border border-[hsl(var(--border))] px-2.5 py-1 text-[0.75rem] font-medium text-ink hover:border-[hsl(var(--accent))]/45"
          >
            Summarize in chat
          </button>
        </div>
      )}
    </div>
  )
}

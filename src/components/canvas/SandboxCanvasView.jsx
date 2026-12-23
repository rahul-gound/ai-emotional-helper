import React from 'react'
import { Code2, Play, RotateCcw, SplitSquareHorizontal } from 'lucide-react'
import { useAppStore } from '@/store/useAppStore.ts'
import { cn } from '@/lib/utils'

export function sandboxToMarkdown(artifact) {
  if (!artifact) return ''
  return [`# ${artifact.title || 'Sandbox'}`, '', artifact.description || '', '', '```html', artifact.code || '', '```'].join('\n').trim()
}

export function SandboxCanvasView({ artifact }) {
  const activeSessionId = useAppStore((s) => s.activeId)
  const updateArtifact = useAppStore((s) => s.updateArtifact)
  const [viewMode, setViewMode] = React.useState('preview') // 'preview' | 'split' | 'code'
  const [draftCode, setDraftCode] = React.useState(artifact?.code || '')
  const [runCode, setRunCode] = React.useState(artifact?.code || '')

  React.useEffect(() => {
    setDraftCode(artifact?.code || '')
    setRunCode(artifact?.code || '')
  }, [artifact?.id])

  const run = () => {
    setRunCode(draftCode)
    if (activeSessionId && artifact?.id) {
      updateArtifact(activeSessionId, artifact.id, { code: draftCode })
    }
  }

  const reset = () => {
    setDraftCode(artifact?.code || '')
    setRunCode(artifact?.code || '')
  }

  return (
    <div className="flex h-full flex-col bg-[hsl(var(--bg))]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[hsl(var(--ink))]/[0.08] bg-[hsl(var(--card))] px-3.5 py-2">
        <div className="flex items-center gap-1 rounded-md border border-[hsl(var(--ink))]/[0.09] bg-[hsl(var(--surface-2))] p-0.5">
          {[
            { id: 'preview', label: 'Preview', icon: Play },
            { id: 'split', label: 'Split', icon: SplitSquareHorizontal },
            { id: 'code', label: 'HTML/JS', icon: Code2 },
          ].map((t) => {
            const Icon = t.icon
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setViewMode(t.id)}
                className={cn(
                  'inline-flex h-7 items-center gap-1 rounded-sm px-2.5 text-[0.72rem] font-medium',
                  viewMode === t.id ? 'bg-[hsl(var(--card))] text-ink shadow-soft' : 'text-soft hover:text-ink'
                )}
              >
                <Icon className="h-3 w-3" />
                <span>{t.label}</span>
              </button>
            )
          })}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={reset}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-[hsl(var(--ink))]/[0.1] px-2 text-[0.72rem] text-soft hover:text-ink"
          >
            <RotateCcw className="h-3 w-3" />
            <span>Reset</span>
          </button>
          <button
            type="button"
            onClick={run}
            className="inline-flex h-7 items-center gap-1 rounded-md bg-[hsl(var(--accent))] px-2.5 text-[0.72rem] font-medium text-[hsl(var(--accent-foreground))]"
          >
            <Play className="h-3 w-3" />
            <span>Run</span>
          </button>
        </div>
      </div>

      <div
        className={cn(
          'grid min-h-0 flex-1',
          viewMode === 'split' ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'
        )}
      >
        {viewMode !== 'code' && (
          <div className="min-h-0 flex-1 bg-white">
            <iframe
              title={artifact?.title || 'Code sandbox preview'}
              sandbox="allow-scripts"
              srcDoc={runCode}
              className="h-full w-full border-0"
            />
          </div>
        )}

        {viewMode !== 'preview' && (
          <textarea
            value={draftCode}
            onChange={(e) => setDraftCode(e.target.value)}
            spellCheck={false}
            aria-label="Editable HTML/CSS/JS source"
            className="overlay-scroll min-h-[260px] flex-1 resize-none border-t border-[hsl(var(--ink))]/[0.08] bg-[hsl(var(--card))] p-3.5 font-mono text-[0.75rem] leading-relaxed text-ink outline-none lg:border-l lg:border-t-0"
          />
        )}
      </div>
    </div>
  )
}

export default SandboxCanvasView

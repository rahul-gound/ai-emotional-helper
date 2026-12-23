import React from 'react'
import { CheckCircle2, Circle, Clock } from 'lucide-react'
import { useAppStore } from '@/store/useAppStore.ts'
import { cn } from '@/lib/utils'

export function roadmapToMarkdown(artifact) {
  if (!artifact) return ''
  const lines = [`# ${artifact.title || 'Roadmap'}`, '']
  if (artifact.goal) lines.push(`Goal: ${artifact.goal}`, '')
  for (const phase of artifact.phases || []) {
    lines.push(`## ${phase.title}${phase.timeframe ? ` (${phase.timeframe})` : ''}`)
    for (const m of phase.milestones || []) {
      const box = m.done ? '[x]' : '[ ]'
      lines.push(`- ${box} **${m.title}**${m.estimate ? ` _(${m.estimate})_` : ''}${m.detail ? ` — ${m.detail}` : ''}`)
    }
    lines.push('')
  }
  return lines.join('\n').trim()
}

export function RoadmapView({ artifact }) {
  const activeSessionId = useAppStore((s) => s.activeId)
  const updateArtifact = useAppStore((s) => s.updateArtifact)
  const [phases, setPhases] = React.useState(artifact?.phases || [])

  React.useEffect(() => {
    setPhases(artifact?.phases || [])
  }, [artifact?.id])

  const allMilestones = phases.flatMap((p) => p.milestones || [])
  const doneCount = allMilestones.filter((m) => m.done).length
  const pct = allMilestones.length > 0 ? Math.round((doneCount / allMilestones.length) * 100) : 0

  const toggleMilestone = (phaseId, milestoneId) => {
    const nextPhases = phases.map((p) =>
      p.id !== phaseId
        ? p
        : {
            ...p,
            milestones: p.milestones.map((m) =>
              m.id !== milestoneId ? m : { ...m, done: !m.done }
            ),
          }
    )
    setPhases(nextPhases)
    if (activeSessionId && artifact?.id) {
      updateArtifact(activeSessionId, artifact.id, { phases: nextPhases })
    }
  }

  return (
    <div className="overlay-scroll flex h-full flex-col overflow-y-auto bg-[hsl(var(--bg))] p-5">
      <div className="mb-5 rounded-xl border border-[hsl(var(--ink))]/[0.09] bg-[hsl(var(--card))] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-[1rem] font-semibold text-ink">{artifact?.title || 'Roadmap'}</h3>
            {artifact?.goal && <p className="mt-0.5 text-[0.8125rem] text-soft">{artifact.goal}</p>}
          </div>
          <span className="rounded-md bg-[hsl(var(--accent))]/14 px-2.5 py-1 font-mono text-[0.75rem] font-medium text-[hsl(var(--accent))]">
            {doneCount}/{allMilestones.length} · {pct}%
          </span>
        </div>
        <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[hsl(var(--ink))]/[0.08]">
          <div
            className="h-full rounded-full bg-[hsl(var(--accent))] transition-all duration-300"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      <div className="space-y-4">
        {phases.map((phase, pi) => {
          const pDone = (phase.milestones || []).filter((m) => m.done).length
          return (
            <section
              key={phase.id || pi}
              className="rounded-xl border border-[hsl(var(--ink))]/[0.09] bg-[hsl(var(--card))] p-4"
            >
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[hsl(var(--ink))]/[0.07] pb-2.5">
                <div className="flex items-center gap-2">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[hsl(var(--accent))]/14 font-mono text-[0.7rem] font-semibold text-[hsl(var(--accent))]">
                    {pi + 1}
                  </span>
                  <h4 className="text-[0.875rem] font-semibold text-ink">{phase.title}</h4>
                </div>
                <div className="flex items-center gap-2 text-[0.72rem] text-muted-ink">
                  {phase.timeframe && <span>{phase.timeframe}</span>}
                  <span className="font-mono">
                    {pDone}/{phase.milestones?.length || 0}
                  </span>
                </div>
              </div>

              <div className="space-y-2">
                {(phase.milestones || []).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => toggleMilestone(phase.id, m.id)}
                    className={cn(
                      'flex w-full items-start gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors',
                      m.done
                        ? 'border-emerald-500/25 bg-emerald-500/[0.06]'
                        : 'border-[hsl(var(--ink))]/[0.08] bg-[hsl(var(--surface-2))]/50 hover:border-[hsl(var(--accent))]/40'
                    )}
                  >
                    {m.done ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
                    ) : (
                      <Circle className="mt-0.5 h-4 w-4 shrink-0 text-muted-ink" />
                    )}
                    <div className="min-w-0 flex-1">
                      <p
                        className={cn(
                          'text-[0.8125rem] font-medium',
                          m.done ? 'text-soft line-through' : 'text-ink'
                        )}
                      >
                        {m.title}
                      </p>
                      {m.detail && <p className="mt-0.5 text-[0.75rem] text-soft">{m.detail}</p>}
                    </div>
                    {m.estimate && (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded bg-[hsl(var(--card))] px-2 py-0.5 font-mono text-[0.6875rem] text-muted-ink">
                        <Clock className="h-2.5 w-2.5" />
                        {m.estimate}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </section>
          )
        })}
      </div>
    </div>
  )
}

export default RoadmapView

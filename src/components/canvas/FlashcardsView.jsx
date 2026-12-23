import React from 'react'
import { ChevronLeft, ChevronRight, Eye, RotateCcw, Shuffle } from 'lucide-react'
import { cn } from '@/lib/utils'

export function flashcardsToMarkdown(artifact) {
  if (!artifact) return ''
  const lines = [`# ${artifact.title || 'Flashcards'}`, '']
  if (artifact.topic) lines.push(`Topic: ${artifact.topic}`, '')
  for (const [idx, c] of (artifact.cards || []).entries()) {
    lines.push(`## Card ${idx + 1}${c.tag ? ` (${c.tag})` : ''}`)
    lines.push(`**Q:** ${c.front}`)
    lines.push(`**A:** ${c.back}`)
    if (c.hint) lines.push(`*Hint:* ${c.hint}`)
    lines.push('')
  }
  return lines.join('\n').trim()
}

export function FlashcardsView({ artifact }) {
  const [cards, setCards] = React.useState(artifact?.cards || [])
  const [index, setIndex] = React.useState(0)
  const [flipped, setFlipped] = React.useState(false)
  const [showHint, setShowHint] = React.useState(false)
  const [ratings, setRatings] = React.useState({})

  React.useEffect(() => {
    setCards(artifact?.cards || [])
    setIndex(0)
    setFlipped(false)
    setShowHint(false)
    setRatings({})
  }, [artifact?.id])

  const card = cards[index] || null
  const masteredCount = Object.values(ratings).filter((r) => r === 'easy' || r === 'good').length
  const pct = cards.length > 0 ? Math.round((masteredCount / cards.length) * 100) : 0

  const move = (delta) => {
    if (!cards.length) return
    setIndex((i) => (i + delta + cards.length) % cards.length)
    setFlipped(false)
    setShowHint(false)
  }

  const rate = (level) => {
    if (!card) return
    setRatings((prev) => ({ ...prev, [card.id]: level }))
    if (level === 'again' && cards.length > 1) {
      // Re-queue slightly later in the current pass
      setCards((prev) => {
        const cur = prev[index]
        const next = prev.filter((_, i) => i !== index)
        const insertAt = Math.min(next.length, index + 2)
        next.splice(insertAt, 0, cur)
        return next
      })
      setFlipped(false)
      setShowHint(false)
    } else {
      move(1)
    }
  }

  const shuffle = () => {
    setCards((prev) => {
      const copy = [...prev]
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1))
        ;[copy[i], copy[j]] = [copy[j], copy[i]]
      }
      return copy
    })
    setIndex(0)
    setFlipped(false)
    setShowHint(false)
  }

  const reset = () => {
    setCards(artifact?.cards || [])
    setIndex(0)
    setFlipped(false)
    setShowHint(false)
    setRatings({})
  }

  if (!card) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-[0.875rem] text-soft">
        No flashcards found in this deck.
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col bg-[hsl(var(--bg))] p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[0.75rem] text-soft">
          <span className="font-mono tabular-nums text-ink">
            {index + 1} / {cards.length}
          </span>
          {artifact?.topic && <span className="text-muted-ink">· {artifact.topic}</span>}
          <span className="rounded bg-[hsl(var(--accent))]/14 px-2 py-0.5 font-mono text-[0.7rem] text-[hsl(var(--accent))]">
            {pct}% mastered
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={shuffle}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-[hsl(var(--ink))]/[0.1] bg-[hsl(var(--surface-2))] px-2.5 text-[0.72rem] text-soft hover:text-ink"
          >
            <Shuffle className="h-3 w-3" />
            <span>Shuffle</span>
          </button>
          <button
            type="button"
            onClick={reset}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-[hsl(var(--ink))]/[0.1] bg-[hsl(var(--surface-2))] px-2.5 text-[0.72rem] text-soft hover:text-ink"
          >
            <RotateCcw className="h-3 w-3" />
            <span>Reset</span>
          </button>
        </div>
      </div>

      {/* Progress bar */}
      <div className="mb-5 h-1.5 w-full overflow-hidden rounded-full bg-[hsl(var(--ink))]/[0.08]">
        <div
          className="h-full rounded-full bg-[hsl(var(--accent))] transition-all duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>

      {/* Flip Card */}
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center">
        <button
          type="button"
          onClick={() => setFlipped((f) => !f)}
          className="flex min-h-[260px] w-full max-w-lg flex-col items-center justify-center rounded-2xl border border-[hsl(var(--ink))]/[0.12] bg-[hsl(var(--card))] p-8 text-center shadow-soft transition-all duration-200 hover:border-[hsl(var(--accent))]/45"
        >
          <div className="mb-4 flex items-center gap-2">
            <span className="rounded-full bg-[hsl(var(--accent))]/12 px-2.5 py-0.5 text-[0.6875rem] font-medium uppercase tracking-wide text-[hsl(var(--accent))]">
              {flipped ? 'Answer' : 'Prompt'}
            </span>
            {card.tag && (
              <span className="rounded-full bg-[hsl(var(--surface-2))] px-2.5 py-0.5 text-[0.6875rem] text-soft">
                {card.tag}
              </span>
            )}
          </div>
          <p className="max-w-md text-[1.125rem] font-medium leading-relaxed text-ink">
            {flipped ? card.back : card.front}
          </p>
          <span className="mt-6 text-[0.72rem] text-muted-ink">
            Click card to flip {flipped ? 'back to prompt' : 'for answer'}
          </span>
        </button>

        {!flipped && card.hint && (
          <div className="mt-3">
            {showHint ? (
              <p className="rounded-lg border border-[hsl(var(--ink))]/[0.08] bg-[hsl(var(--surface-2))] px-3 py-1.5 text-[0.78rem] text-soft">
                Hint: {card.hint}
              </p>
            ) : (
              <button
                type="button"
                onClick={() => setShowHint(true)}
                className="inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[0.75rem] text-soft hover:text-ink"
              >
                <Eye className="h-3.5 w-3.5" />
                <span>Show hint</span>
              </button>
            )}
          </div>
        )}

        {/* Spaced repetition buttons */}
        {flipped && (
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            {[
              { id: 'again', label: 'Again', cls: 'border-rose-500/35 text-rose-500 hover:bg-rose-500/10' },
              { id: 'hard', label: 'Hard', cls: 'border-amber-500/35 text-amber-500 hover:bg-amber-500/10' },
              { id: 'good', label: 'Good', cls: 'border-sky-500/35 text-sky-500 hover:bg-sky-500/10' },
              { id: 'easy', label: 'Easy', cls: 'border-emerald-500/35 text-emerald-500 hover:bg-emerald-500/10' },
            ].map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => rate(b.id)}
                className={cn(
                  'h-8 rounded-md border bg-[hsl(var(--card))] px-3.5 text-[0.75rem] font-medium transition-colors',
                  b.cls
                )}
              >
                {b.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Nav footer */}
      <div className="mt-4 flex items-center justify-between border-t border-[hsl(var(--ink))]/[0.08] pt-3">
        <button
          type="button"
          onClick={() => move(-1)}
          className="inline-flex h-8 items-center gap-1 rounded-md border border-[hsl(var(--ink))]/[0.1] px-3 text-[0.75rem] text-soft hover:text-ink"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          <span>Previous</span>
        </button>
        <button
          type="button"
          onClick={() => move(1)}
          className="inline-flex h-8 items-center gap-1 rounded-md border border-[hsl(var(--ink))]/[0.1] px-3 text-[0.75rem] text-soft hover:text-ink"
        >
          <span>Next</span>
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  )
}

export default FlashcardsView

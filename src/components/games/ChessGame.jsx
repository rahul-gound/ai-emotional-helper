import React from 'react'
import { Chess } from 'chess.js'
import { Check, Copy, Download, Lightbulb, Repeat2, RotateCcw, Undo2 } from 'lucide-react'
import { PresenceMark } from '@/components/Brand.jsx'
import { requestChessCoachHint, requestChessMove } from '@/services/api.ts'
import { cn } from '@/lib/utils'

const PIECE_UNICODE = {
  wp: '♙', wn: '♘', wb: '♗', wr: '♖', wq: '♕', wk: '♔',
  bp: '♟', bn: '♞', bb: '♝', br: '♜', bq: '♛', bk: '♚',
}

const PIECE_VALUE = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 20000 }
const SIMPLE_POINTS = { p: 1, n: 3, b: 3, r: 5, q: 9 }
const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1']
const DIFFICULTIES = [
  { id: 'chill', label: 'Chill' },
  { id: 'balanced', label: 'Balanced' },
  { id: 'sharp', label: 'Sharp' },
]

function formatEngineBadge(source, model) {
  if (source === 'gemini-decision') {
    if (model === 'gemini-decision-2') return 'Gemini D2'
    return 'Gemini D1'
  }
  if (source === 'clef') return 'Clef'
  if (model === 'tactical-mate') return 'Mate Finder'
  return 'Local'
}

function computeMaterialDiff(game) {
  const board = game.board()
  let whitePts = 0
  let blackPts = 0
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const piece = board[r][c]
      if (!piece || piece.type === 'k') continue
      const pts = SIMPLE_POINTS[piece.type] || 0
      if (piece.color === 'w') whitePts += pts
      else blackPts += pts
    }
  }
  return whitePts - blackPts
}

function evaluateBoard(game) {
  if (game.isCheckmate()) return game.turn() === 'w' ? -99999 : 99999
  if (game.isDraw()) return 0

  const board = game.board()
  let score = 0
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const piece = board[r][c]
      if (!piece) continue
      const centerBonus = r >= 2 && r <= 5 && c >= 2 && c <= 5 ? 12 : 0
      const val = (PIECE_VALUE[piece.type] || 0) + centerBonus
      score += piece.color === 'b' ? val : -val
    }
  }
  return score
}

function localFallbackMove(fen) {
  const game = new Chess(fen)
  const moves = game.moves({ verbose: true })
  if (!moves.length) return null

  let bestMove = moves[0]
  let bestScore = -Infinity
  for (const move of moves) {
    game.move(move)
    if (game.isCheckmate()) {
      game.undo()
      return move
    }
    const replies = game.moves({ verbose: true })
    let score = 0
    if (!replies.length) {
      score = evaluateBoard(game)
    } else {
      let worst = Infinity
      for (const reply of replies) {
        game.move(reply)
        const s = evaluateBoard(game)
        game.undo()
        if (s < worst) worst = s
      }
      score = worst
    }
    game.undo()
    score += (Math.random() - 0.5) * 6
    if (score > bestScore) {
      bestScore = score
      bestMove = move
    }
  }
  return bestMove
}

function buildPgn(sanHistory, playerColor, game) {
  const today = new Date().toISOString().slice(0, 10).replace(/-/g, '.')
  const whiteName = playerColor === 'w' ? 'Student' : 'Ocita (Gemini Decision)'
  const blackName = playerColor === 'b' ? 'Student' : 'Ocita (Gemini Decision)'
  let result = '*'
  if (game.isCheckmate()) {
    result = game.turn() === 'b' ? '1-0' : '0-1'
  } else if (game.isDraw()) {
    result = '1/2-1/2'
  }
  const moves = []
  for (let i = 0; i < sanHistory.length; i += 2) {
    const num = Math.floor(i / 2) + 1
    moves.push(`${num}. ${sanHistory[i]}${sanHistory[i + 1] ? ` ${sanHistory[i + 1]}` : ''}`)
  }
  return [
    '[Event "Ocita Friendly Game"]',
    `[Date "${today}"]`,
    `[White "${whiteName}"]`,
    `[Black "${blackName}"]`,
    `[Result "${result}"]`,
    '',
    `${moves.join(' ')} ${result}`.trim(),
  ].join('\n')
}

export function ChessGame({ mood, onWin }) {
  const [fen, setFen] = React.useState(() => new Chess().fen())
  const [playerColor, setPlayerColor] = React.useState('w')
  const [flipped, setFlipped] = React.useState(false)
  const [history, setHistory] = React.useState([])
  const [sanHistory, setSanHistory] = React.useState([])
  const [selected, setSelected] = React.useState(null)
  const [thinking, setThinking] = React.useState(false)
  const [coachLoading, setCoachLoading] = React.useState(false)
  const [coachHint, setCoachHint] = React.useState(null)
  const [copiedPgn, setCopiedPgn] = React.useState(false)
  const [lastMove, setLastMove] = React.useState(null)
  const [difficulty, setDifficulty] = React.useState('balanced')
  const [engineBadge, setEngineBadge] = React.useState('Gemini D1')
  const [comment, setComment] = React.useState(
    'You’re White. Playing Ocita on Gemini Decision—push any piece whenever you want a break.'
  )
  const recordedWinRef = React.useRef(false)
  const epochRef = React.useRef(0)
  const sanHistoryRef = React.useRef([])
  sanHistoryRef.current = sanHistory

  const game = React.useMemo(() => new Chess(fen), [fen])
  const board = game.board()
  const isOver = game.isGameOver()
  const aiColor = playerColor === 'w' ? 'b' : 'w'
  const isPlayerTurn = game.turn() === playerColor
  const materialDiff = React.useMemo(() => computeMaterialDiff(game), [game])

  const displayRanks = React.useMemo(() => (flipped ? [...RANKS].reverse() : RANKS), [flipped])
  const displayFiles = React.useMemo(() => (flipped ? [...FILES].reverse() : FILES), [flipped])

  const legalTargets = React.useMemo(() => {
    if (!selected || !isPlayerTurn || isOver) return new Set()
    const moves = game.moves({ square: selected, verbose: true })
    return new Set(moves.map((m) => m.to))
  }, [selected, game, isPlayerTurn, isOver])

  React.useEffect(() => {
    if (!isOver) {
      recordedWinRef.current = false
      return
    }
    if (game.isCheckmate() && game.turn() === aiColor && !recordedWinRef.current) {
      recordedWinRef.current = true
      setComment('Checkmate—you got me! Sharp endgame.')
      onWin?.()
    } else if (game.isCheckmate() && game.turn() === playerColor) {
      setComment('Checkmate—good fight though. Want a rematch?')
    } else if (game.isDraw()) {
      setComment('A draw. Honestly, a peaceful way to end a board.')
    }
  }, [isOver, game, onWin, aiColor, playerColor])

  React.useEffect(() => {
    if (game.turn() !== aiColor || isOver) return

    const currentEpoch = epochRef.current
    let cancelled = false
    setThinking(true)
    setCoachHint(null)

    const runAiTurn = async () => {
      try {
        const res = await requestChessMove(fen, mood, {
          difficulty,
          history: sanHistoryRef.current.slice(-16),
        })
        if (cancelled || epochRef.current !== currentEpoch) return
        setFen(res.fen)
        setLastMove({ from: res.from, to: res.to })
        if (res.san) setSanHistory((s) => [...s, res.san])
        setEngineBadge(formatEngineBadge(res.source, res.model))
        if (res.comment) setComment(res.comment)
      } catch {
        if (cancelled || epochRef.current !== currentEpoch) return
        const next = new Chess(fen)
        const move = localFallbackMove(fen)
        if (move) {
          const applied = next.move(move)
          setFen(next.fen())
          setLastMove({ from: move.from, to: move.to })
          if (applied?.san) setSanHistory((s) => [...s, applied.san])
          setEngineBadge('Local')
          if (next.inCheck()) setComment('Check! Take your time finding a safe square.')
          else setComment('Your turn. No rush at all.')
        }
      } finally {
        if (!cancelled && epochRef.current === currentEpoch) {
          setThinking(false)
        }
      }
    }

    const timer = window.setTimeout(runAiTurn, 220)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [fen, game, isOver, mood, difficulty, aiColor])

  const reset = (nextColor = playerColor) => {
    epochRef.current += 1
    setPlayerColor(nextColor)
    setFlipped(nextColor === 'b')
    setFen(new Chess().fen())
    setHistory([])
    setSanHistory([])
    setSelected(null)
    setLastMove(null)
    setCoachHint(null)
    setThinking(false)
    recordedWinRef.current = false
    setComment(
      nextColor === 'b'
        ? 'Fresh board. You’re Black—Ocita opens as White on Gemini Decision.'
        : 'Fresh board. You’re White—lead whenever you’re ready.'
    )
  }

  const undo = () => {
    if (history.length === 0) return
    epochRef.current += 1
    const prevIdx = history.length - 1
    const prevEntry = history[prevIdx]
    const prevFen = typeof prevEntry === 'string' ? prevEntry : prevEntry.fen
    const prevSanLen = typeof prevEntry === 'string' ? Math.max(0, sanHistory.length - 2) : prevEntry.sanLen
    setHistory((h) => h.slice(0, -1))
    setSanHistory((s) => s.slice(0, prevSanLen))
    setFen(prevFen)
    setSelected(null)
    setLastMove(null)
    setCoachHint(null)
    setThinking(false)
    setComment('No problem—let’s take that move back.')
  }

  const askCoach = async () => {
    if (coachLoading || thinking || isOver || !isPlayerTurn) return
    setCoachLoading(true)
    try {
      const hint = await requestChessCoachHint(fen, mood, sanHistoryRef.current.slice(-16))
      setCoachHint(hint)
      setEngineBadge(formatEngineBadge(hint.source, hint.model))
      if (hint.tip) setComment(`Coach tip: ${hint.tip}`)
    } catch {
      const fallback = localFallbackMove(fen)
      if (fallback) {
        setCoachHint({ from: fallback.from, to: fallback.to, san: fallback.san, tip: `Try ${fallback.san}.` })
        setComment(`Coach tip: Consider ${fallback.san} for a solid position.`)
      }
    } finally {
      setCoachLoading(false)
    }
  }

  const copyPgn = async () => {
    try {
      await navigator.clipboard.writeText(buildPgn(sanHistory, playerColor, game))
      setCopiedPgn(true)
      setTimeout(() => setCopiedPgn(false), 1600)
    } catch {
      /* ignore */
    }
  }

  const downloadPgn = () => {
    const pgn = buildPgn(sanHistory, playerColor, game)
    const blob = new Blob([pgn], { type: 'application/x-chess-pgn;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `ocita-chess-${Date.now()}.pgn`
    a.click()
    URL.revokeObjectURL(url)
  }

  const handleSquareClick = (square) => {
    if (thinking || isOver || !isPlayerTurn) return

    if (selected && legalTargets.has(square)) {
      const next = new Chess(fen)
      const move = next.move({ from: selected, to: square, promotion: 'q' })
      if (move) {
        setHistory((h) => [...h, { fen, sanLen: sanHistory.length }])
        setSanHistory((s) => [...s, move.san])
        setFen(next.fen())
        setLastMove({ from: move.from, to: move.to })
        setSelected(null)
        setCoachHint(null)
        return
      }
    }

    const piece = game.get(square)
    if (piece && piece.color === playerColor) {
      setSelected((prev) => (prev === square ? null : square))
    } else {
      setSelected(null)
    }
  }

  const statusText = game.isCheckmate()
    ? game.turn() === aiColor
      ? 'You won by checkmate'
      : 'Ocita won by checkmate'
    : game.isDraw()
      ? 'Draw'
      : thinking
        ? `Ocita (${engineBadge}) is thinking…`
        : game.inCheck()
          ? 'Your turn — Check!'
          : `Your turn (${playerColor === 'w' ? 'White' : 'Black'})`

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex h-8 items-center gap-2 rounded-md border border-[hsl(var(--ink))]/[0.1] bg-[hsl(var(--surface-2))] px-2.5 text-[0.75rem] font-medium text-ink">
            <span
              className={cn(
                'h-2 w-2 rounded-full',
                thinking ? 'animate-pulse bg-[hsl(var(--accent))]' : 'bg-[hsl(var(--accent))]/65'
              )}
            />
            {statusText}
          </span>
          {materialDiff !== 0 && (
            <span className="inline-flex h-8 items-center rounded-md border border-[hsl(var(--ink))]/[0.08] bg-[hsl(var(--surface-2))] px-2 font-mono text-[0.7rem] tabular-nums text-soft">
              {materialDiff > 0 ? `White +${materialDiff}` : `Black +${Math.abs(materialDiff)}`}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div
            role="group"
            aria-label="Chess AI difficulty"
            className="inline-flex h-8 items-center rounded-md border border-[hsl(var(--ink))]/[0.1] bg-[hsl(var(--surface-2))] p-0.5"
          >
            {DIFFICULTIES.map((lvl) => {
              const active = difficulty === lvl.id
              return (
                <button
                  key={lvl.id}
                  type="button"
                  onClick={() => setDifficulty(lvl.id)}
                  className={cn(
                    'h-full rounded-sm px-2 text-[0.7rem] font-medium transition-colors',
                    active
                      ? 'bg-[hsl(var(--card))] text-ink shadow-soft'
                      : 'text-soft hover:text-ink'
                  )}
                >
                  {lvl.label}
                </button>
              )
            })}
          </div>
          <button
            type="button"
            onClick={undo}
            disabled={history.length === 0}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[hsl(var(--ink))]/[0.1] px-2.5 text-[0.75rem] text-soft transition-colors duration-150 hover:text-ink disabled:opacity-40"
          >
            <Undo2 className="h-3.5 w-3.5" strokeWidth={1.5} />
            <span>Undo</span>
          </button>
          <button
            type="button"
            onClick={() => reset(playerColor)}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[hsl(var(--ink))]/[0.1] px-2.5 text-[0.75rem] text-soft transition-colors duration-150 hover:text-ink"
          >
            <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.5} />
            <span>New board</span>
          </button>
        </div>
      </div>

      {/* Play side, flip, AI Coach & PGN export bar */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="inline-flex items-center gap-1 rounded-md border border-[hsl(var(--ink))]/[0.09] bg-[hsl(var(--surface-2))] p-0.5 text-[0.7rem]">
          {[
            { id: 'w', label: 'Play White' },
            { id: 'b', label: 'Play Black' },
          ].map((side) => (
            <button
              key={side.id}
              type="button"
              onClick={() => reset(side.id)}
              className={cn(
                'h-6 rounded-sm px-2 font-medium transition-colors',
                playerColor === side.id
                  ? 'bg-[hsl(var(--card))] text-ink shadow-soft'
                  : 'text-soft hover:text-ink'
              )}
            >
              {side.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setFlipped((f) => !f)}
            title="Flip board perspective"
            className="inline-flex h-7 items-center gap-1 rounded-md border border-[hsl(var(--ink))]/[0.1] px-2 text-[0.7rem] text-soft hover:text-ink"
          >
            <Repeat2 className="h-3 w-3" />
            <span>Flip</span>
          </button>
          <button
            type="button"
            onClick={askCoach}
            disabled={coachLoading || thinking || isOver || !isPlayerTurn}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-[hsl(var(--accent))]/35 bg-[hsl(var(--accent))]/[0.08] px-2 text-[0.7rem] font-medium text-[hsl(var(--accent))] hover:bg-[hsl(var(--accent))]/[0.14] disabled:opacity-40"
          >
            <Lightbulb className="h-3 w-3" />
            <span>{coachLoading ? 'Thinking…' : 'Coach hint'}</span>
          </button>
          <button
            type="button"
            onClick={copyPgn}
            disabled={sanHistory.length === 0}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-[hsl(var(--ink))]/[0.1] px-2 text-[0.7rem] text-soft hover:text-ink disabled:opacity-40"
          >
            {copiedPgn ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
            <span>{copiedPgn ? 'Copied' : 'PGN'}</span>
          </button>
          <button
            type="button"
            onClick={downloadPgn}
            disabled={sanHistory.length === 0}
            title="Download .pgn file"
            className="inline-flex h-7 items-center gap-1 rounded-md border border-[hsl(var(--ink))]/[0.1] px-2 text-[0.7rem] text-soft hover:text-ink disabled:opacity-40"
          >
            <Download className="h-3 w-3" />
            <span>.pgn</span>
          </button>
        </div>
      </div>

      <div className="mx-auto w-full max-w-[336px] overflow-hidden rounded-lg border border-[hsl(var(--ink))]/[0.14] shadow-soft">
        <div className="grid grid-cols-8">
          {displayRanks.map((rank) =>
            displayFiles.map((file) => {
              const rIdx = RANKS.indexOf(rank)
              const cIdx = FILES.indexOf(file)
              const sq = `${file}${rank}`
              const piece = board[rIdx][cIdx]
              const isDark = (rIdx + cIdx) % 2 === 1
              const isSelected = selected === sq
              const isTarget = legalTargets.has(sq)
              const isLast = lastMove && (lastMove.from === sq || lastMove.to === sq)
              const isCoach = coachHint && (coachHint.from === sq || coachHint.to === sq)

              return (
                <button
                  key={sq}
                  type="button"
                  onClick={() => handleSquareClick(sq)}
                  aria-label={`Square ${sq}${piece ? ` ${piece.color === 'w' ? 'White' : 'Black'} ${piece.type}` : ''}`}
                  className={cn(
                    'relative flex aspect-square items-center justify-center select-none transition-colors',
                    isDark ? 'bg-[#3563a8]/35 dark:bg-[#234373]' : 'bg-[#f4f8ff] dark:bg-[#dce8f8]',
                    isLast && 'ring-2 ring-inset ring-sky-400/70',
                    isCoach && 'ring-2 ring-inset ring-amber-400',
                    isSelected && 'bg-sky-300/65 dark:bg-sky-500/45'
                  )}
                >
                  {piece && (
                    <span
                      className={cn(
                        'flex h-[78%] w-[78%] items-center justify-center rounded-full text-[1.35rem] leading-none sm:text-[1.5rem]',
                        piece.color === 'w'
                          ? 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-900/20'
                          : 'bg-slate-900 text-white shadow-sm ring-1 ring-white/25'
                      )}
                    >
                      {PIECE_UNICODE[`${piece.color}${piece.type}`]}
                    </span>
                  )}
                  {isTarget && (
                    <span
                      className={cn(
                        'pointer-events-none absolute rounded-full',
                        piece
                          ? 'inset-0.5 border-2 border-sky-500'
                          : 'h-3 w-3 bg-sky-500/75 ring-2 ring-white/60'
                      )}
                    />
                  )}
                </button>
              )
            })
          )}
        </div>
      </div>

      {sanHistory.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto rounded-md border border-[hsl(var(--ink))]/[0.07] bg-[hsl(var(--surface-2))]/70 px-2.5 py-1.5 font-mono text-[0.7rem] text-soft">
          {Array.from({ length: Math.ceil(sanHistory.length / 2) }).map((_, pairIdx) => {
            const wMove = sanHistory[pairIdx * 2]
            const bMove = sanHistory[pairIdx * 2 + 1]
            return (
              <span key={pairIdx} className="shrink-0 whitespace-nowrap">
                <span className="text-muted-ink">{pairIdx + 1}.</span>{' '}
                <span className="text-ink">{wMove}</span>
                {bMove ? <span className="ml-1 text-soft">{bMove}</span> : null}
              </span>
            )
          })}
        </div>
      )}

      <div className="flex items-start gap-2.5 rounded-lg border border-[hsl(var(--ink))]/[0.08] bg-[hsl(var(--surface-2))] px-3.5 py-2.5">
        <PresenceMark size={18} className="mt-0.5 text-[hsl(var(--accent))]" />
        <p className="text-[0.8125rem] leading-relaxed text-soft">
          <span className="font-medium text-ink">Ocita ({engineBadge}):</span> {comment}
        </p>
      </div>
    </div>
  )
}

export default ChessGame

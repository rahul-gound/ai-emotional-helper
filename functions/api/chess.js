import { chooseChessMoveWithClef, getChessCoachAdvice } from '../../shared/clef.js'

export async function onRequestPost(context) {
  try {
    const body = await context.request.json()
    const fen = typeof body?.fen === 'string' ? body.fen.trim() : ''
    if (!fen) return json({ error: 'Missing board FEN' }, 400)

    const result =
      body?.action === 'coach'
        ? await getChessCoachAdvice({
            fen,
            mood: body.mood || 'calm',
            history: Array.isArray(body.history) ? body.history : [],
            env: context.env,
          })
        : await chooseChessMoveWithClef({
            fen,
            mood: body.mood || 'calm',
            difficulty: body.difficulty || 'balanced',
            history: Array.isArray(body.history) ? body.history : [],
            env: context.env,
          })

    if (result.error) return json({ error: result.error }, 400)
    return json(result, 200)
  } catch (err) {
    console.error('Chess API error:', err?.message || err)
    return json({ error: 'Chess move failed' }, 500)
  }
}

function json(payload, status) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

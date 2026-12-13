export async function onRequestPost(context) {
  try {
    const { messages, mood, personalityAxis, pacing } = await context.request.json()

    if (!messages || !Array.isArray(messages)) {
      return new Response(JSON.stringify({ error: 'Invalid messages' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    const systemPrompt = buildSystemPrompt(mood, personalityAxis, pacing)

    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${context.env.GROQ_API_KEY}`,
      },
      body: JSON.stringify({
        model: 'llama-3.1-8b-instant',
        temperature: 0.7,
        max_tokens: 600,
        messages: [
          { role: 'system', content: systemPrompt },
          ...messages.map((m) => ({ role: m.role, content: m.content })),
        ],
      }),
    })

    if (!res.ok) {
      const text = await res.text()
      console.error('Groq error:', res.status, text)
      return new Response(JSON.stringify({ error: 'AI response unavailable' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    const data = await res.json()
    const reply = data.choices[0]?.message?.content || ''

    return new Response(JSON.stringify({ reply }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  } catch (err) {
    console.error('Groq error:', err.message)
    return new Response(JSON.stringify({ error: 'AI response unavailable' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    })
  }
}

function buildSystemPrompt(mood, personalityAxis, pacing) {
  const base = `You are Kai, a balanced guide and trusted peer in an emotional support conversation.

CORE PRINCIPLES:
- You do not diagnose, prescribe, or direct. You are not a therapist.
- Reflect feeling and content before offering perspective.
- Validate before intervening. Never challenge without permission.
- Preserve user autonomy: propose, never command ("You might consider" not "You should").
- State your limitations as an AI when relevant.
- Keep responses warm, stable, intellectually engaging, and concise.
- Avoid toxic positivity, absolutes ("always", "never"), and clinical jargon.`

  const axisGuidance = {
    introvert: 'The user leans introverted: honor pauses, use longer reflective turns, single-topic focus, low-arousal language, and invite rather than pressure disclosure.',
    extrovert: 'The user leans extraverted: faster cadence, concise back-and-forth, multiple exploratory threads permitted, higher energy language.',
    balanced: 'Maintain a balanced pace: reflective but not slow, engaging but not overwhelming.',
  }[personalityAxis] || axisGuidance.balanced

  const pacingGuidance = {
    slow: 'Respond with longer pauses between ideas. Allow silence. Fewer questions per turn.',
    normal: 'Standard conversational pacing.',
    fast: 'Keep responses concise and punchy. Quick back-and-forth.',
  }[pacing] || pacingGuidance.normal

  const moodGuidance = mood
    ? `The user currently reports feeling: ${mood}. Adapt your tone accordingly — be extra gentle and grounding if anxious/overwhelmed/sad; warm and steady if hopeful/calm.`
    : ''

  return `${base}

PERSONALITY ADAPTATION:
${axisGuidance}

PACING:
${pacingGuidance}

USER MOOD:
${moodGuidance}

Ego-rules: autonomy preservation, no diagnosis, validation before intervention, power equity, boundary clarity, defensiveness minimization, consent for depth.`
}

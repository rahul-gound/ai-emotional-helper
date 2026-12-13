const API_BASE = import.meta.env.VITE_API_BASE || ''

export async function sendChatMessage({
  messages,
  mood,
  personalityAxis,
  pacing,
}: {
  messages: Array<{ role: string; content: string }>
  mood?: string | null
  personalityAxis?: string
  pacing?: string
}) {
  const res = await fetch(`${API_BASE}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages, mood, personalityAxis, pacing }),
  })

  if (!res.ok) {
    throw new Error(`Chat API error: ${res.status}`)
  }

  const data = await res.json()
  return data.reply
}

export async function checkHealth() {
  const res = await fetch(`${API_BASE}/api/health`)
  return res.ok
}

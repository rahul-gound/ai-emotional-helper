# Kai — AI Emotional Helper UI

A psychologically-aware, calming emotional support interface built with React, Tailwind CSS, Framer Motion, and deployed on **Cloudflare Pages + Functions**.

## Architecture (Cloudflare)

```
ui/                          # Cloudflare Pages project
├── functions/
│   ├── chat.js              # Pages Function: POST /api/chat (Groq proxy)
│   └── health.js            # Pages Function: GET /api/health
├── src/
│   ├── App.jsx              # Root layout: header, chat, input, preferences
│   ├── main.jsx             # React entry point
│   ├── index.css            # Design system: Tailwind base/components/utilities
│   ├── store/useAppStore.ts # Zustand state: messages, mood, preferences, rapport
│   ├── hooks/useEmotionTheme.ts  # Mood → ambient color/theme mapping
│   ├── services/api.ts      # HTTP client for /api/chat
│   └── components/
│       ├── ChatContainer.jsx # Message list + AI response orchestration
│       ├── MessageBubble.jsx  # Individual chat message (user/assistant)
│       ├── MessageInput.jsx   # Message composition + send
│       ├── MoodSelector.jsx   # Mood check-in (7 options, optional)
│       ├── BreathingGuide.jsx # 4-7-8 guided breathing exercise
│       └── PreferencesPanel.jsx # Pacing, message length, dark mode
├── wrangler.toml            # Cloudflare Pages config
├── .dev.vars                # Local dev secrets (GROQ_API_KEY)
├── vite.config.js
├── package.json
└── README.md
```

## Design principles

- **Emotion-first, task-second**: The interface responds to the user's emotional state before optimizing for efficiency.
- **Calm technology**: Information appears only when needed; the interface recedes when not in use.
- **Agency preservation**: The user always controls pace, depth, and termination.
- **Trauma-informed design**: Predictable interactions, clear exits, no dark patterns, no forced engagement.
- **Accessibility**: WCAG 2.1 AA compliant, full keyboard navigation, `prefers-reduced-motion` support.

## Color palette

| Role | Hex | Usage |
|------|-----|-------|
| Slate dark | `#0f172a` | Primary text |
| Calm base | `#f0f9ff` | Ambient backgrounds |
| Calm surface | `#ffffff` | Cards, input |
| Terracotta | `#e8755c` | Attention / difficult truths |
| Moss green | `#86a873` | Calm / grounding |
| Indigo | `#6366f1` | Primary actions / brand |
| Coral | `#fb923c` | Gentle alerts |

## Animations

- `fade-in` — 400ms ease-out, slides up 8px
- `slide-up` — 500ms ease-out, slides up 20px
- `breathing` — 6s scale pulse for idle/ambient states
- `pulse-soft` — 4s opacity pulse for streaming messages

## Getting a free Groq API key

Groq offers a generous free tier (14,400 requests/day on Llama-3.1-8b-instant), fast inference, and no waitlist.

1. Go to https://groq.com and create a free account.
2. Navigate to **API Keys** in the dashboard.
3. Create a new API key.
4. Copy the key.

## Local development

```bash
cd /vercel/sandbox/workspace/ui
npm install

# Copy .dev.vars and add your Groq API key
cp .dev.vars .dev.vars.local  # or just edit .dev.vars
# Edit .dev.vars: GROQ_API_KEY=gsk_your_key_here

# Run frontend + functions together via Wrangler
npm run dev
# Opens at http://localhost:5173 with /api/chat proxied to Cloudflare Functions
```

## Deploy to Cloudflare Pages

```bash
cd /vercel/sandbox/workspace/ui

# 1. Build
npm run build

# 2. Deploy
npm run deploy
```

**Or connect via GitHub:**
1. Push the `ui/` folder to a GitHub repository.
2. In Cloudflare Dashboard → Pages → Create a project → Connect to Git.
3. Select your repo, set:
   - **Framework preset:** Vite
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
   - **Root directory:** `/ui` (if repo contains more than just the UI)
4. Add `GROQ_API_KEY` in Pages → Settings → Environment Variables (Production).
5. Deploy on every `git push`.

## Environment variables

| Variable | Required | Description |
|----------|----------|-------------|
| `GROQ_API_KEY` | Yes | Your Groq API key (set in Cloudflare Pages env vars) |

## Free alternatives

| Provider | Free tier | Notes |
|----------|-----------|-------|
| Groq | 14,400 req/day | Fastest, recommended default |
| Hugging Face | Limited | Open models, community inference |
| Ollama | 100% free | Self-hosted locally, zero API cost |

To swap providers, edit `functions/chat.js` — replace the Groq REST call with your preferred provider while keeping the same `/api/chat` contract (`{ messages, mood, personalityAxis, pacing }` → `{ reply }`).

## Accessibility notes

- All interactive elements are keyboard navigable
- `:focus-visible` rings use indigo with slate offset
- `prefers-reduced-motion` disables all animations
- Color contrast meets WCAG AA for body text (4.5:1) and large text (3:1)
- ARIA labels on all icon buttons

## Data safety

Kai is a supportive companion, not a therapist. The system prompt enforces ego-rules: no diagnosis, validation before intervention, autonomy preservation, and defensiveness minimization. User conversation history is stored in browser state (Zustand) and can be cleared at any time.

import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type Mood = 'calm' | 'anxious' | 'sad' | 'angry' | 'hopeful' | 'neutral' | 'overwhelmed'

export type PersonalityAxis = 'introvert' | 'extrovert' | 'balanced'

export interface UserPreferences {
  personalityAxis: PersonalityAxis
  pacing: 'slow' | 'normal' | 'fast'
  messageLength: 'concise' | 'balanced' | 'detailed'
  darkMode: boolean
  focusMode: boolean
  showMoodCheckin: boolean
  fontSize: 'sm' | 'base' | 'lg'
  breathingGuideEnabled: boolean
}

export interface Message {
  id: string
  role: 'user' | 'assistant'
  content: string
  timestamp: Date
  mood?: Mood
  depthLevel?: 1 | 2 | 3
  isStreaming?: boolean
}

export interface AppState {
  messages: Message[]
  userPreferences: UserPreferences
  currentMood: Mood | null
  isTyping: boolean
  isBreathing: boolean
  isFocusMode: boolean
  rapportLevel: number // 0-100
  addMessage: (message: Omit<Message, 'id' | 'timestamp'>) => void
  setTyping: (typing: boolean) => void
  setMood: (mood: Mood | null) => void
  setPreferences: (prefs: Partial<UserPreferences>) => void
  toggleFocusMode: () => void
  toggleBreathing: () => void
  setRapportLevel: (level: number) => void
  clearMessages: () => void
  streamMessage: (content: string) => void
}

const defaultPreferences: UserPreferences = {
  personalityAxis: 'balanced',
  pacing: 'normal',
  messageLength: 'balanced',
  darkMode: false,
  focusMode: false,
  showMoodCheckin: true,
  fontSize: 'base',
  breathingGuideEnabled: true,
}

export const useAppStore = create<AppState>()(
  persist(
    (set, get) => ({
      messages: [],
      userPreferences: defaultPreferences,
      currentMood: null,
      isTyping: false,
      isBreathing: false,
      isFocusMode: false,
      rapportLevel: 0,

      addMessage: (message) =>
        set((state) => ({
          messages: [
            ...state.messages,
            { ...message, id: crypto.randomUUID(), timestamp: new Date() },
          ],
        })),

      setTyping: (typing) => set({ isTyping: typing }),

      setMood: (mood) => set({ currentMood: mood }),

      setPreferences: (prefs) =>
        set((state) => ({
          userPreferences: { ...state.userPreferences, ...prefs },
        })),

      toggleFocusMode: () => set((state) => ({ isFocusMode: !state.isFocusMode })),

      toggleBreathing: () => set((state) => ({ isBreathing: !state.isBreathing })),

      setRapportLevel: (level) => set({ rapportLevel: Math.max(0, Math.min(100, level)) }),

      clearMessages: () => set({ messages: [] }),

      streamMessage: (content) =>
        set((state) => {
          const last = state.messages[state.messages.length - 1]
          if (last?.role === 'assistant' && last.isStreaming) {
            return {
              messages: state.messages.map((m, i) =>
                i === state.messages.length - 1
                  ? { ...m, content: m.content + content }
                  : m
              ),
            }
          }
          return {
            messages: [
              ...state.messages,
              { role: 'assistant', content, id: crypto.randomUUID(), timestamp: new Date(), isStreaming: true },
            ],
          }
        }),
    }),
    {
      name: 'ai-emotional-helper-storage',
      partialize: (state) => ({ userPreferences: state.userPreferences }),
    }
  )
)

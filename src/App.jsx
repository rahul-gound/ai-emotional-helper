import React from 'react'
import { Moon, Sun, Settings } from 'lucide-react'
import { useAppStore } from '@/store/useAppStore.ts'
import { useEmotionTheme } from '@/hooks/useEmotionTheme.ts'
import { ChatContainer } from './components/ChatContainer.jsx'
import { MessageInput } from './components/MessageInput.jsx'
import { MoodSelector } from './components/MoodSelector.jsx'
import { BreathingGuide } from './components/BreathingGuide.jsx'
import { PreferencesPanel } from './components/PreferencesPanel.jsx'

export function App() {
  const { isFocusMode, userPreferences, currentMood, toggleFocusMode } = useAppStore(
    (s) => ({
      isFocusMode: s.isFocusMode,
      userPreferences: s.userPreferences,
      currentMood: s.currentMood,
      toggleFocusMode: s.toggleFocusMode,
    })
  )
  const { ambientClass } = useEmotionTheme()

  return (
    <div className={`min-h-screen flex flex-col ${ambientClass}`}>
      <header className="border-b border-slate-100 bg-white/80 backdrop-blur-md sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-2xl bg-accent-indigo flex items-center justify-center text-white text-xs font-semibold shadow-soft">
              K
            </div>
            <h1 className={`font-serif text-xl font-semibold tracking-tight ${userPreferences.darkMode ? 'text-white' : 'text-slate-900'}`}>
              Kai
            </h1>
          </div>
          <div className="flex items-center gap-2">
            <button
              className="btn-ghost p-2 rounded-xl"
              aria-label="Toggle dark mode"
              title="Toggle dark mode"
            >
              {userPreferences.darkMode ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
            </button>
            <button className="btn-ghost p-2 rounded-xl" aria-label="Open settings" title="Settings">
              <Settings className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      <main className={`flex-1 relative ${isFocusMode ? 'overflow-hidden' : ''}`}>
        <div className="absolute inset-0 -z-10 bg-calm-surface/80" />
        {!isFocusMode && !currentMood && (
          <div className="max-w-4xl mx-auto px-6 pt-6 pb-4">
            <MoodSelector />
          </div>
        )}
        <ChatContainer />
        {!isFocusMode && currentMood && (
          <div className="max-w-sm mx-auto px-6 pt-4 pb-24">
            <BreathingGuide />
          </div>
        )}
      </main>

      {!isFocusMode && <MessageInput />}

      <PreferencesPanel />
    </div>
  )
}

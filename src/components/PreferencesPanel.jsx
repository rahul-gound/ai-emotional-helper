import { motion } from 'framer-motion'
import { Maximize, Minimize, Wind, Settings } from 'lucide-react'
import { useAppStore } from '@/store/useAppStore.ts'
import { MoodSelector } from './MoodSelector'
import { BreathingGuide } from './BreathingGuide'

export function PreferencesPanel() {
  const { isFocusMode, toggleFocusMode, userPreferences, setPreferences } = useAppStore(
    (s) => ({ isFocusMode: s.isFocusMode, toggleFocusMode: s.toggleFocusMode, userPreferences: s.userPreferences, setPreferences: s.setPreferences })
  )

  return (
    <motion.div
      initial={{ opacity: 0, x: 20 }}
      animate={{ opacity: 1, x: 0 }}
      className="fixed top-0 right-0 h-full w-full md:w-80 bg-white border-l border-slate-100 shadow-soft-lg z-40 transform transition-transform duration-300"
    >
      <div className="h-full flex flex-col p-6">
        <div className="flex items-center justify-between mb-6">
          <h2 className="h3">Preferences</h2>
          <button
            onClick={toggleFocusMode}
            className="btn-ghost p-2 rounded-xl"
            aria-label="Close preferences"
            title="Close"
          >
            {isFocusMode ? <Maximize className="w-5 h-5" /> : <Minimize className="w-5 h-5" />}
          </button>
        </div>

        <div className="space-y-6">
          <section>
            <h3 className="caption mb-4">Pacing</h3>
            <div className="flex gap-2">
              {['slow', 'normal', 'fast'].map((pace) => (
                <button
                  key={pace}
                  onClick={() => setPreferences({ pacing: pace })}
                  className={`flex-1 py-2 rounded-xl text-xs font-medium transition-all duration-200 ${
                    userPreferences.pacing === pace
                      ? 'bg-accent-indigo text-white shadow-sm'
                      : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {pace.charAt(0).toUpperCase() + pace.slice(1)}
                </button>
              ))}
            </div>
          </section>

          <section>
            <h3 className="caption mb-4">Message length</h3>
            <div className="flex gap-2">
              {['concise', 'balanced', 'detailed'].map((len) => (
                <button
                  key={len}
                  onClick={() => setPreferences({ messageLength: len })}
                  className={`flex-1 py-2 rounded-xl text-xs font-medium transition-all duration-200 ${
                    userPreferences.messageLength === len
                      ? 'bg-accent-indigo text-white shadow-sm'
                      : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {len.charAt(0).toUpperCase() + len.slice(1)}
                </button>
              ))}
            </div>
          </section>

          <section className="pt-4 border-t border-slate-100">
            <h3 className="caption mb-4">Breathing guide</h3>
            <button
              className="w-full flex items-center justify-between py-3 rounded-xl border border-slate-200 bg-white text-slate-700 text-sm font-medium hover:bg-slate-50 transition-colors"
              onClick={() => {}}
            >
              <span>Guided breathing exercises</span>
              <Wind className="w-4 h-4 text-slate-400" />
            </button>
          </section>
        </div>

        <div className="mt-auto pt-6 border-t border-slate-100">
          <p className="caption text-slate-400 mb-2">Version 0.1.0</p>
          <p className="text-xs text-slate-500 leading-relaxed">
            Kai is a supportive companion, not a therapist. If you're in crisis, please reach out to a mental health professional or emergency services.
          </p>
        </div>
      </div>
    </motion.div>
  )
}

export default PreferencesPanel

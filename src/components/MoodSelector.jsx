import { motion } from 'framer-motion'
import { useAppStore } from '@/store/useAppStore.ts'
import { useEmotionTheme, MOOD_OPTIONS } from '@/hooks/useEmotionTheme.ts'

export function MoodSelector() {
  const { currentMood, setMood } = useAppStore((s) => ({ currentMood: s.currentMood, setMood: s.setMood }))

  return (
    <div className="max-w-4xl mx-auto px-6 pt-8 pb-4">
      <div className="flex items-center justify-between mb-4">
        <h2 className="h3">How are you feeling right now?</h2>
        <p className="caption text-slate-500">Optional — helps me adapt my pacing and tone.</p>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {MOOD_OPTIONS.map((mood) => {
          const isSelected = currentMood === mood.value
          return (
            <button
              key={mood.value}
              onClick={() => setMood(mood.value)}
              className={`rounded-2xl border px-4 py-3.5 text-sm font-medium transition-all duration-200 focus-visible:ring-2 focus-visible:ring-offset-1 ${
                isSelected
                  ? 'border-calm-soft bg-calm-base shadow-sm'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50'
              } ${mood.value === 'neutral' ? 'text-slate-500' : ''}`}
              aria-pressed={isSelected}
              title={mood.label}
            >
              <span className="text-lg leading-none">{mood.icon}</span>
              <span className="ml-2 block">{mood.label}</span>
            </button>
          )
        })}
      </div>
      {currentMood && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="mt-4 flex items-center gap-2 text-sm text-slate-600"
        >
          <span className="w-2 h-2 rounded-full bg-accent-green animate-pulse" />
          Thanks for sharing. I'll keep this in mind as we talk.
        </motion.div>
      )}
    </div>
  )
}

export default MoodSelector

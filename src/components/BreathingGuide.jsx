import { motion } from 'framer-motion'
import { Wind } from 'lucide-react'
import { useAppStore } from '@/store/useAppStore'

export function BreathingGuide() {
  const { isBreathing, toggleBreathing } = useAppStore((s) => ({ isBreathing: s.isBreathing, toggleBreathing: s.toggleBreathing }))
   const [phase, setPhase] = React.useState('idle')
   const [count, setCount] = React.useState(4)

  React.useEffect(() => {
    if (!isBreathing) {
      setPhase('idle')
      setCount(4)
      return
    }

     const phases = [
        { phase: 'inhale', duration: 4000 },
        { phase: 'hold', duration: 7000 },
        { phase: 'exhale', duration: 8000 },
      ]

    let index = 0
    let remaining = phases[index].duration / 1000

    const timer = setInterval(() => {
      remaining -= 1
      setCount(Math.max(0, Math.ceil(remaining)))
      if (remaining <= 0) {
        index = (index + 1) % phases.length
        setPhase(phases[index].phase)
        remaining = phases[index].duration / 1000
      }
    }, 1000)

    setPhase(phases[0].phase)
    return () => clearInterval(timer)
  }, [isBreathing])

     const phaseConfig = {
      inhale: { label: 'Inhale', color: 'bg-accent-green/20', scale: 1 },
      hold: { label: 'Hold', color: 'bg-accent-indigo/20', scale: 1.1 },
      exhale: { label: 'Exhale', color: 'bg-accent-coral/20', scale: 1 },
      idle: { label: 'Ready', color: 'bg-slate-100', scale: 1 },
    }

    const cfg = phaseConfig[phase] || phaseConfig.idle

  return (
    <div className="max-w-sm mx-auto px-6 pt-8 pb-4">
      <button
        onClick={toggleBreathing}
        className="w-full flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors focus-visible:ring-2 focus-visible:ring-accent-indigo"
        aria-pressed={isBreathing}
      >
        {isBreathing ? (
          <>
            <Pause className="w-5 h-5" />
            <span>Pause breathing guide</span>
          </>
        ) : (
          <>
            <Wind className="w-5 h-5" />
            <span>Start 4-7-8 breathing</span>
          </>
        )}
      </button>

      <div
        className={`relative w-32 h-32 mx-auto mt-10 rounded-full border-4 border-dashed border-slate-200 flex items-center justify-center transition-all duration-700 ease-in-out ${
          isBreathing ? 'border-current' : ''
        } ${cfg.color}`}
        style={{ borderColor: cfg.color.replace('bg-', '').replace('/20', '') }}
      >
        <motion.div
          className="relative w-24 h-24 rounded-full bg-slate-100 shadow-sm flex items-center justify-center"
          animate={{ scale: cfg.scale }}
          transition={{ duration: 0.7, ease: 'easeInOut' }}
        >
          <span className="text-2xl font-medium text-slate-700">{count}</span>
        </motion.div>
        <span className="absolute -top-8 left-1/2 -translate-x-1/2 text-xs font-medium text-slate-500 uppercase tracking-wider">
          {cfg.label}
        </span>
      </div>

      <p className="mt-4 text-center text-sm text-slate-600 leading-relaxed">
        A gentle 4-7-8 rhythm to help settle your nervous system. Breathe at your own pace — there's no right way to do this.
      </p>
    </div>
  )
}

import React from 'react'

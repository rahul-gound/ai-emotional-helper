import { useAppStore } from '@/store/useAppStore.ts'
import type { Mood } from '@/store/useAppStore'

const MOOD_CONFIG: Record<Mood, { label: string; color: string; ambient: string; icon: string }> = {
  calm: { label: 'Calm', color: 'bg-accent-green/10 text-accent-green border-accent-green/20', ambient: 'ambient-moss', icon: '🌿' },
  anxious: { label: 'Anxious', color: 'bg-accent-coral/10 text-accent-coral border-accent-coral/20', ambient: 'ambient-terracotta', icon: '🌀' },
  sad: { label: 'Sad', color: 'bg-slate-100 text-slate-600 border-slate-200', ambient: 'ambient-indigo', icon: '💙' },
  angry: { label: 'Angry', color: 'bg-accent-coral/10 text-accent-coral border-accent-coral/20', ambient: 'ambient-terracotta', icon: '🔥' },
  hopeful: { label: 'Hopeful', color: 'bg-accent-green/10 text-accent-green border-accent-green/20', ambient: 'ambient-moss', icon: '✨' },
  overwhelmed: { label: 'Overwhelmed', color: 'bg-accent-indigo/10 text-accent-indigo border-accent-indigo/20', ambient: 'ambient-indigo', icon: '🌊' },
  neutral: { label: 'Neutral', color: 'bg-slate-100 text-slate-600 border-slate-200', ambient: '', icon: '•' },
}

export function useEmotionTheme() {
  const currentMood = useAppStore((s) => s.currentMood)
  const config = currentMood ? MOOD_CONFIG[currentMood] : null

  return {
    mood: currentMood,
    config,
    ambientClass: config?.ambient || '',
    colorClass: config?.color || 'bg-slate-100 text-slate-600 border-slate-200',
    icon: config?.icon || '•',
    label: config?.label || 'Neutral',
  }
}

export const MOOD_OPTIONS: { value: Mood; label: string; icon: string }[] = [
  { value: 'calm', label: 'Calm', icon: '🌿' },
  { value: 'anxious', label: 'Anxious', icon: '🌀' },
  { value: 'sad', label: 'Sad', icon: '💙' },
  { value: 'angry', label: 'Angry', icon: '🔥' },
  { value: 'hopeful', label: 'Hopeful', icon: '✨' },
  { value: 'overwhelmed', label: 'Overwhelmed', icon: '🌊' },
  { value: 'neutral', label: 'Neutral', icon: '•' },
]

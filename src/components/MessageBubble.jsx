import { motion } from 'framer-motion'
import { useAppStore } from '@/store/useAppStore.ts'

export function MessageBubble({ message }) {
  const isUser = message.role === 'user'
  const isStreaming = message.isStreaming

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 10 }}
      transition={{ duration: 0.3 }}
      className={`flex w-full mb-6 animate-${isStreaming ? 'pulse-soft' : 'none'} ${
        isUser ? 'flex-row-reverse' : ''
      }`}
    >
      <div
        className={`max-w-[80%] rounded-3xl px-5 py-4 shadow-gentle border ${
          isUser
            ? 'bg-accent-indigo text-white border-accent-indigo/30 ml-auto text-sm leading-relaxed'
            : 'bg-white text-slate-800 border-slate-100 mr-auto text-sm leading-relaxed'
        }`}
      >
        {message.content}
        {isStreaming && (
          <span className="ml-1 h-4 w-px bg-current animate-pulse" />
        )}
        <div className="mt-2 flex items-center justify-between">
          <span className="text-[0.65rem] opacity-50 uppercase tracking-wider">
            {isUser ? 'You' : 'Kai'}
          </span>
          {message.mood && (
            <span className="text-[0.6rem] opacity-40 ml-2">{message.mood}</span>
          )}
        </div>
      </div>
    </motion.div>
  )
}

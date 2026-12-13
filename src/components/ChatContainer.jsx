import React from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { useAppStore } from '@/store/useAppStore.ts'
import { sendChatMessage } from '@/services/api.ts'

function ChatContainer() {
  const { messages, isTyping, setTyping, addMessage, userPreferences, currentMood } = useAppStore(
    (s) => ({
      messages: s.messages,
      isTyping: s.isTyping,
      setTyping: s.setTyping,
      addMessage: s.addMessage,
      userPreferences: s.userPreferences,
      currentMood: s.currentMood,
    })
  )

  React.useEffect(() => {
    const lastUser = messages[messages.length - 1]
    if (lastUser?.role === 'user' && !lastUser.isStreaming) {
      setTyping(true)
      ;(async () => {
        try {
          const reply = await sendChatMessage({
            messages: messages.map((m) => ({ role: m.role, content: m.content })),
            mood: currentMood || undefined,
            personalityAxis: userPreferences.personalityAxis,
            pacing: userPreferences.pacing,
          })
          setTyping(false)
          addMessage({ role: 'assistant', content: reply, mood: 'calm' })
        } catch (err) {
          setTyping(false)
          addMessage({
            role: 'assistant',
            content:
              "I'm having trouble connecting right now. Please try again in a moment, or reach out to a trusted person if you need immediate support.",
            mood: 'calm',
          })
        }
      })()
    }
  }, [messages, setTyping, addMessage, userPreferences, currentMood])

  return (
    <div className="flex-1 overflow-y-auto p-6 md:p-12 scroll-smooth">
      <div className="max-w-3xl mx-auto">
        <AnimatePresence>
          {messages.map((msg) => (
            <MessageBubble key={msg.id} message={msg} />
          ))}
        </AnimatePresence>
        {isTyping && (
          <div className="flex w-full justify-start mb-6">
            <div className="bg-white text-slate-500 border border-slate-100 rounded-3xl px-5 py-4 shadow-gentle text-sm">
              <span className="flex items-center gap-1">
                Kai is typing
                <span className="animate-bounce">.</span>
                <span className="animate-bounce" style={{ animationDelay: '0.2s' }}>.</span>
                <span className="animate-bounce" style={{ animationDelay: '0.4s' }}>.</span>
              </span>
            </div>
          </div>
        )}
        <div className="h-24" />
      </div>
    </div>
  )
}

function MessageBubble({ message }) {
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

export { ChatContainer }

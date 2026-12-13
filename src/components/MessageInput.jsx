import React from 'react'
import { Send } from 'lucide-react'
import { useAppStore } from '@/store/useAppStore.ts'

export function MessageInput() {
  const { addMessage } = useAppStore((s) => ({ addMessage: s.addMessage }))
  const [text, setText] = React.useState('')
  const [isComposing, setIsComposing] = React.useState(false)

   const handleSubmit = (e) => {
    e.preventDefault()
    if (!text.trim() || isComposing) return
    addMessage({ role: 'user', content: text.trim() })
    setText('')
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="sticky bottom-0 z-20 w-full border-t border-slate-100 bg-white/95 backdrop-blur-md pb-4 pt-3"
    >
      <div className="max-w-4xl mx-auto px-6">
        <div className="flex items-end gap-3">
          <div className="flex-1 relative">
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              onCompositionStart={() => setIsComposing(true)}
              onCompositionEnd={() => setIsComposing(false)}
              placeholder="What's on your mind?"
              rows={1}
              maxRows={6}
              className="input resize-none min-h-[48px] md:min-h-[56px] pr-12"
              spellCheck={true}
            />
            <div className="absolute right-3 bottom-3 text-slate-400 text-xs">
              {text.length} / 2000
            </div>
          </div>
          <button
            type="submit"
            disabled={!text.trim() || isComposing}
            className="btn-primary disabled:opacity-30 disabled:pointer-events-none min-w-[48px] p-0"
            aria-label="Send message"
          >
            <Send className="w-5 h-5" />
          </button>
        </div>
      </div>
    </form>
  )
}

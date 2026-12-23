import React from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  ArrowUp,
  BarChart3,
  Clapperboard,
  Code2,
  FileText,
  Gauge,
  Globe,
  Image as ImageIcon,
  Layers,
  ListChecks,
  Loader2,
  Map,
  MessageCircle,
  Paperclip,
  Presentation,
  X,
} from 'lucide-react'
import { MENTION_PLUGINS, extractPluginMentions } from '../../shared/plugins.js'
import { CHIP_MOTION } from '@/lib/motion.ts'
import { useAppStore } from '@/store/useAppStore.ts'
import { useChat } from '@/hooks/useChat.ts'
import {
  ACCEPTED_FILE_TYPES,
  MAX_ATTACHMENTS,
  formatFileSize,
  processUploadedFile,
} from '@/lib/files.ts'
import { cn } from '@/lib/utils'

const TASK_MODES = [
  {
    id: 'talk',
    label: 'Chat',
    shortLabel: 'Chat',
    icon: MessageCircle,
    placeholder: 'Write what is on your mind, paste a URL, or drop notes...',
    prefix: '',
  },
  {
    id: 'video',
    label: 'Video',
    shortLabel: 'Video',
    icon: Clapperboard,
    placeholder: 'Describe a concept to animate in Video Studio...',
    prefix: '@video ',
    matchRe: /(?:^|\s)@(video|animate|motion)\b|\b(video|animate|animation|visuali[sz]e)\b/i,
  },
  {
    id: 'slides',
    label: 'Slides',
    shortLabel: 'Slides',
    icon: Presentation,
    placeholder: 'Topic or notes for a structured slide deck...',
    prefix: '@presentation ',
    matchRe: /(?:^|\s)@(presentation|slides?|deck|ppt)\b|\b(slide|slides|presentation|deck|ppt)\b/i,
  },
  {
    id: 'image',
    label: 'Image',
    shortLabel: 'Image',
    icon: ImageIcon,
    placeholder: 'Diagram, flowchart, infographic, or poster to draw...',
    prefix: '@image ',
    matchRe: /(?:^|\s)@(image|img|diagram|infographic|graphic|svg|poster)\b|\b(diagram|infographic|flowchart|mind\s*map|poster|svg)\b/i,
  },
  {
    id: 'quiz',
    label: 'Quiz',
    shortLabel: 'Quiz',
    icon: ListChecks,
    placeholder: 'Topic or notes to test yourself on...',
    prefix: '@quiz ',
    matchRe: /(?:^|\s)@(quiz|test)\b|\b(quiz|mcq|test me|flashcard)\b/i,
  },
  {
    id: 'browser',
    label: 'Browser',
    shortLabel: 'Browser',
    icon: Globe,
    placeholder: 'Enter a website URL or domain (e.g. ferasetu.com) to browse live...',
    prefix: '@browser ',
    matchRe: /(?:^|\s)@(browser|web|browse)\b|\b(use\s+browser|open\s+browser|browse|visit)\b/i,
  },
]

const MENTION_ICONS = {
  presentation: Presentation,
  video: Clapperboard,
  image: ImageIcon,
  flashcards: Layers,
  roadmap: Map,
  chart: BarChart3,
  sandbox: Code2,
  quiz: ListChecks,
  browser: Globe,
}

const PACING_CYCLE = [
  { id: 'slow', label: 'Slow pace' },
  { id: 'normal', label: 'Steady' },
  { id: 'fast', label: 'Quick' },
]

export function Composer() {
  const draft = useAppStore((s) => s.draft)
  const setDraft = useAppStore((s) => s.setDraft)
  const pacing = useAppStore((s) => s.prefs.pacing)
  const setPreferences = useAppStore((s) => s.setPreferences)
  const pendingAttachments = useAppStore((s) => s.pendingAttachments)
  const addPendingAttachments = useAppStore((s) => s.addPendingAttachments)
  const removePendingAttachment = useAppStore((s) => s.removePendingAttachment)
  const typingFor = useAppStore((s) => s.typingFor)
  const { send } = useChat()

  const [mode, setMode] = React.useState('talk')
  const [composing, setComposing] = React.useState(false)
  const [focused, setFocused] = React.useState(false)
  const [dragging, setDragging] = React.useState(false)
  const [processing, setProcessing] = React.useState(false)
  const [uploadError, setUploadError] = React.useState('')
  const [mentionOpen, setMentionOpen] = React.useState(false)
  const [mentionQuery, setMentionQuery] = React.useState('')
  const [mentionStart, setMentionStart] = React.useState(-1)
  const [mentionIndex, setMentionIndex] = React.useState(0)

  const textareaRef = React.useRef(null)
  const fileInputRef = React.useRef(null)

  const pluginPrefs = useAppStore((s) => s.prefs.plugins)
  const activeMentions = React.useMemo(() => extractPluginMentions(draft), [draft])
  const filteredMentions = React.useMemo(() => {
    const q = mentionQuery.toLowerCase()
    return MENTION_PLUGINS.filter((p) => {
      if (p.id === 'browser' && pluginPrefs?.browser === false) return false
      if (p.id === 'presentation' && pluginPrefs?.presentation === false) return false
      if (p.id === 'video' && pluginPrefs?.video === false) return false
      if (p.id === 'image' && pluginPrefs?.image === false) return false
      if (!q) return true
      return (
        p.handle.slice(1).includes(q) ||
        p.name.toLowerCase().includes(q) ||
        p.aliases.some((a) => a.slice(1).includes(q))
      )
    })
  }, [mentionQuery, pluginPrefs])

  const syncMentionMenu = (value, caretPos) => {
    const pos = typeof caretPos === 'number' ? caretPos : value.length
    const before = value.slice(0, pos)
    const match = before.match(/(?:^|\s)(@([a-z0-9_-]*))$/i)
    if (match) {
      const token = match[1]
      const start = pos - token.length
      setMentionOpen(true)
      setMentionQuery(match[2] || '')
      setMentionStart(start)
      setMentionIndex(0)
    } else {
      setMentionOpen(false)
      setMentionQuery('')
      setMentionStart(-1)
    }
  }

  const insertMention = (plugin) => {
    const el = textareaRef.current
    const caret = el?.selectionStart ?? draft.length
    const start = mentionStart >= 0 ? mentionStart : caret
    const prefix = draft.slice(0, start)
    const suffix = draft.slice(caret)
    const token = `${plugin.handle} `
    const nextDraft = `${prefix}${token}${suffix.replace(/^\s+/, '')}`
    setDraft(nextDraft)
    setMentionOpen(false)
    setMentionQuery('')
    setMentionStart(-1)
    window.requestAnimationFrame(() => {
      if (!textareaRef.current) return
      const nextCaret = prefix.length + token.length
      textareaRef.current.focus()
      textareaRef.current.setSelectionRange(nextCaret, nextCaret)
    })
  }

  const removeMention = (pluginId) => {
    const target = MENTION_PLUGINS.find((p) => p.id === pluginId)
    if (!target) return
    const tokens = [target.handle, ...(target.aliases || [])]
    let next = draft
    for (const tok of tokens) {
      next = next.replace(new RegExp(`(^|\\s)${tok}\\b\\s*`, 'gi'), '$1')
    }
    setDraft(next.trimStart())
    textareaRef.current?.focus()
  }

  const activeMode = TASK_MODES.find((m) => m.id === mode) || TASK_MODES[0]
  const activePace = PACING_CYCLE.find((p) => p.id === pacing) || PACING_CYCLE[1]
  const busy = Boolean(typingFor)
  const canSend = (draft.trim().length > 0 || pendingAttachments.length > 0) && !busy && !processing

  // Auto-grow between 1 row (~40px) and ~6 rows (160px), then scroll internally
  React.useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = '0px'
    el.style.height = `${Math.max(40, Math.min(el.scrollHeight, 160))}px`
  }, [draft])

  React.useEffect(() => {
    const handleKey = (e) => {
      if (e.key === 'Escape' && focused) textareaRef.current?.blur()
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [focused])

  const handleFiles = async (fileList) => {
    const files = Array.from(fileList || [])
    if (!files.length) return
    setUploadError('')

    const remaining = MAX_ATTACHMENTS - pendingAttachments.length
    if (remaining <= 0) {
      setUploadError(`You can attach up to ${MAX_ATTACHMENTS} files per message.`)
      return
    }

    setProcessing(true)
    try {
      const processed = []
      for (const file of files.slice(0, remaining)) {
        const item = await processUploadedFile(file)
        processed.push(item)
      }
      if (processed.length) addPendingAttachments(processed)
      if (files.length > remaining) {
        setUploadError(`Only the first ${remaining} file(s) were added (max ${MAX_ATTACHMENTS}).`)
      }
    } catch (err) {
      setUploadError(err?.message || 'Could not read that file.')
    } finally {
      setProcessing(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const handlePaste = (e) => {
    const items = Array.from(e.clipboardData?.items || [])
    const imageFiles = items
      .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
      .map((item) => item.getAsFile())
      .filter(Boolean)
    if (imageFiles.length > 0) {
      e.preventDefault()
      handleFiles(imageFiles)
    }
  }

  const submit = () => {
    if (!canSend) return
    setUploadError('')
    let finalText = draft.trim()
    if (activeMode.id !== 'talk' && activeMode.prefix) {
      if (!finalText && pendingAttachments.length > 0) {
        finalText = `${activeMode.prefix}my attached notes`
      } else if (finalText && activeMode.matchRe && !activeMode.matchRe.test(finalText)) {
        finalText = `${activeMode.prefix}${finalText}`
      }
    }
    send(finalText)
    setMode('talk')
    setMentionOpen(false)
  }

  const cyclePace = () => {
    const idx = PACING_CYCLE.findIndex((p) => p.id === pacing)
    const next = PACING_CYCLE[(idx + 1) % PACING_CYCLE.length]
    setPreferences({ pacing: next.id })
  }

  return (
    <div className="relative z-20 w-full shrink-0 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <div className="mx-auto w-full max-w-chat">
        <div
          onDragOver={(e) => {
            e.preventDefault()
            if (!busy) setDragging(true)
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) setDragging(false)
          }}
          onDrop={(e) => {
            e.preventDefault()
            setDragging(false)
            if (!busy && e.dataTransfer?.files?.length) {
              handleFiles(e.dataTransfer.files)
            }
          }}
          className={cn(
            'relative rounded-md border bg-[hsl(var(--surface))] p-3 shadow-soft transition-all duration-150',
            dragging
              ? 'border-[hsl(var(--accent))] bg-[hsl(var(--accent))]/[0.05] ring-2 ring-[hsl(var(--ring))]/30'
              : focused
                ? 'border-[hsl(var(--accent))] ring-2 ring-[hsl(var(--ring))]/25'
                : 'border-[hsl(var(--border))] hover:border-[hsl(var(--ink))]/25'
          )}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={ACCEPTED_FILE_TYPES}
            className="hidden"
            onChange={(e) => handleFiles(e.target.files)}
          />

          {(pendingAttachments.length > 0 || processing) && (
            <div className="mb-2 flex flex-wrap gap-2">
              <AnimatePresence initial={false}>
                {pendingAttachments.map((att) => (
                  <motion.div
                    key={att.id}
                    layout="position"
                    {...CHIP_MOTION}
                    className="flex max-w-[230px] items-center gap-2 rounded-sm border border-[hsl(var(--border))] bg-[hsl(var(--surface-2))] p-1.5 pr-2"
                  >
                    {att.kind === 'image' && att.dataUrl ? (
                      <img
                        src={att.dataUrl}
                        alt={att.name}
                        className="h-8 w-8 shrink-0 rounded-sm object-cover ring-1 ring-[hsl(var(--ink))]/10"
                      />
                    ) : (
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm bg-[hsl(var(--accent))]/14 text-[hsl(var(--accent))]">
                        <FileText className="h-4 w-4" strokeWidth={1.6} />
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[0.8125rem] font-medium text-ink">{att.name}</p>
                      <p className="font-mono text-[0.75rem] text-muted-ink">
                        {att.pageCount ? `${att.pageCount}p · ` : ''}
                        {formatFileSize(att.size)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => removePendingAttachment(att.id)}
                      aria-label={`Remove ${att.name}`}
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-sm text-muted-ink transition-colors duration-150 hover:bg-[hsl(var(--ink))]/10 hover:text-ink"
                    >
                      <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                  </motion.div>
                ))}
              </AnimatePresence>
              {processing && (
                <div className="flex items-center gap-2 rounded-sm border border-[hsl(var(--border))] bg-[hsl(var(--surface-2))] px-2.5 py-1.5 text-[0.8125rem] text-soft">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[hsl(var(--accent))]" />
                  <span>Reading file…</span>
                </div>
              )}
            </div>
          )}

          {uploadError && (
            <p className="pb-2 text-[0.8125rem] text-[hsl(var(--danger))]">{uploadError}</p>
          )}

          {(mode !== 'talk' || activeMentions.length > 0) && (
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {mode !== 'talk' && (
                  <span className="inline-flex items-center gap-1.5 rounded-sm bg-[hsl(var(--accent))]/14 px-2 py-0.5 text-[0.8125rem] font-medium text-[hsl(var(--accent))]">
                    <activeMode.icon className="h-3.5 w-3.5" />
                    <span>{activeMode.label} mode</span>
                  </span>
                )}
                {activeMentions.map((id) => {
                  const plugin = MENTION_PLUGINS.find((p) => p.id === id)
                  if (!plugin) return null
                  const Icon = MENTION_ICONS[id] || Globe
                  return (
                    <span
                      key={id}
                      className="inline-flex items-center gap-1 rounded-sm border border-[hsl(var(--accent))]/30 bg-[hsl(var(--accent))]/[0.1] px-2 py-0.5 text-[0.75rem] font-medium text-[hsl(var(--accent))]"
                    >
                      <Icon className="h-3 w-3" />
                      <span>{plugin.handle}</span>
                      <button
                        type="button"
                        onClick={() => removeMention(id)}
                        aria-label={`Remove ${plugin.handle}`}
                        className="ml-0.5 rounded hover:text-ink"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  )
                })}
              </div>
              {mode !== 'talk' && (
                <button
                  type="button"
                  onClick={() => setMode('talk')}
                  className="text-[0.8125rem] text-muted-ink transition-colors duration-150 hover:text-ink"
                >
                  Reset
                </button>
              )}
            </div>
          )}

          {/* @mention plugin autocomplete popover */}
          <AnimatePresence>
            {mentionOpen && filteredMentions.length > 0 && (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 4 }}
                transition={{ duration: 0.14 }}
                role="listbox"
                aria-label="Plugin mentions"
                className="absolute bottom-[calc(100%+8px)] left-0 right-0 z-30 overflow-hidden rounded-lg border border-[hsl(var(--ink))]/[0.14] bg-[hsl(var(--card))] p-1.5 shadow-soft sm:right-auto sm:w-[340px]"
              >
                <div className="px-2 pb-1 pt-0.5 text-[0.6875rem] font-medium text-muted-ink">
                  Plugins — type @ to call a studio
                </div>
                {filteredMentions.map((plugin, idx) => {
                  const Icon = MENTION_ICONS[plugin.id] || Globe
                  const active = idx === mentionIndex
                  return (
                    <button
                      key={plugin.id}
                      type="button"
                      role="option"
                      aria-selected={active}
                      onMouseDown={(e) => {
                        e.preventDefault()
                        insertMention(plugin)
                      }}
                      onMouseEnter={() => setMentionIndex(idx)}
                      className={cn(
                        'flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left transition-colors',
                        active
                          ? 'bg-[hsl(var(--accent))]/[0.12] text-ink'
                          : 'text-soft hover:bg-[hsl(var(--surface-2))] hover:text-ink'
                      )}
                    >
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[hsl(var(--accent))]/14 text-[hsl(var(--accent))]">
                        <Icon className="h-3.5 w-3.5" strokeWidth={1.7} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5 text-[0.8125rem] font-medium text-ink">
                          <span>{plugin.handle}</span>
                          <span className="text-[0.7rem] font-normal text-muted-ink">
                            {plugin.name}
                          </span>
                        </span>
                        <span className="block truncate text-[0.72rem] text-soft">
                          {plugin.shortDesc}
                        </span>
                      </span>
                    </button>
                  )
                })}
              </motion.div>
            )}
          </AnimatePresence>

          {/* Auto-growing textarea + bottom action toolbar */}
          <div className="flex items-end gap-2">
            <label htmlFor="ocita-composer" className="sr-only">
              Message Ocita
            </label>
            <textarea
              id="ocita-composer"
              ref={textareaRef}
              value={draft}
              rows={1}
              maxLength={4000}
              onChange={(e) => {
                const val = e.target.value
                setDraft(val)
                syncMentionMenu(val, e.target.selectionStart)
              }}
              onClick={(e) => syncMentionMenu(e.currentTarget.value, e.currentTarget.selectionStart)}
              onFocus={() => setFocused(true)}
              onBlur={() => {
                setFocused(false)
                setTimeout(() => setMentionOpen(false), 120)
              }}
              onPaste={handlePaste}
              onCompositionStart={() => setComposing(true)}
              onCompositionEnd={() => setComposing(false)}
              onKeyDown={(e) => {
                if (mentionOpen && filteredMentions.length > 0) {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault()
                    setMentionIndex((i) => (i + 1) % filteredMentions.length)
                    return
                  }
                  if (e.key === 'ArrowUp') {
                    e.preventDefault()
                    setMentionIndex((i) => (i - 1 + filteredMentions.length) % filteredMentions.length)
                    return
                  }
                  if (e.key === 'Enter' || e.key === 'Tab') {
                    e.preventDefault()
                    insertMention(filteredMentions[mentionIndex] || filteredMentions[0])
                    return
                  }
                  if (e.key === 'Escape') {
                    e.preventDefault()
                    setMentionOpen(false)
                    return
                  }
                }
                if (e.key === 'Enter' && !e.shiftKey && !composing) {
                  e.preventDefault()
                  if (canSend) submit()
                }
              }}
              placeholder={
                dragging
                  ? 'Drop screenshot, PDF, or notes here...'
                  : mode === 'talk'
                    ? 'Message Ocita, or type @presentation, @video, @image, @quiz...'
                    : activeMode.placeholder
              }
              aria-label="Message Ocita"
              className="composer-textarea overlay-scroll max-h-[160px] min-h-[40px] flex-1 resize-none py-1.5 text-[1rem] leading-[1.5] text-ink placeholder:text-muted-ink"
            />
          </div>

          <div className="mt-2 flex items-center justify-between gap-2 border-t border-[hsl(var(--border))] pt-2">
            <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto pb-0.5 sm:pb-0">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={processing || pendingAttachments.length >= MAX_ATTACHMENTS}
                aria-label="Attach file or image"
                title="Attach screenshot, PDF, notes, or code"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm border border-[hsl(var(--border))] bg-[hsl(var(--surface-2))] text-soft transition-colors duration-150 hover:border-[hsl(var(--ink))]/25 hover:text-ink disabled:opacity-45"
              >
                <Paperclip className="h-4 w-4" strokeWidth={1.65} />
              </button>

              <div role="group" aria-label="Workspace mode" className="flex shrink-0 items-center gap-1">
                {TASK_MODES.map((m) => {
                  const Icon = m.icon
                  const isActive = mode === m.id
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setMode(m.id)
                        textareaRef.current?.focus()
                      }}
                      className={cn(
                        'press-scale inline-flex h-8 shrink-0 items-center gap-1.5 rounded-sm border px-2 text-[0.8125rem] font-medium transition-all duration-150',
                        isActive
                          ? 'border-[hsl(var(--accent))]/50 bg-[hsl(var(--accent))]/[0.12] text-ink'
                          : 'border-transparent bg-transparent text-soft hover:border-[hsl(var(--border))] hover:bg-[hsl(var(--surface-2))] hover:text-ink'
                      )}
                    >
                      <Icon
                        className={cn('h-3.5 w-3.5 shrink-0', isActive ? 'text-[hsl(var(--accent))]' : 'text-muted-ink')}
                        strokeWidth={1.7}
                      />
                      <span>{m.shortLabel}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {draft.length > 1200 && (
                <span className="font-mono text-[0.8125rem] tabular-nums text-muted-ink">
                  {draft.length}/4000
                </span>
              )}

              <button
                type="button"
                onClick={cyclePace}
                title="Adjust reply pacing"
                aria-label={`Reply pacing: ${activePace.label}`}
                className="hidden h-8 items-center gap-1.5 rounded-sm border border-[hsl(var(--border))] bg-[hsl(var(--surface-2))] px-2.5 text-[0.8125rem] text-soft transition-colors duration-150 hover:text-ink sm:inline-flex"
              >
                <Gauge className="h-3.5 w-3.5 text-muted-ink" strokeWidth={1.6} />
                <span>{activePace.label}</span>
              </button>

              <button
                type="button"
                onClick={submit}
                disabled={!canSend}
                aria-label={busy ? 'Sending disabled while Ocita is replying' : 'Send message'}
                title={busy ? 'Ocita is replying…' : 'Send message (Enter)'}
                className={cn(
                  'press-scale flex h-8 w-8 shrink-0 items-center justify-center rounded-sm transition-all duration-150',
                  canSend
                    ? 'bg-[hsl(var(--accent))] text-[hsl(var(--accent-foreground))] shadow-inset hover:opacity-90'
                    : 'cursor-not-allowed bg-[hsl(var(--ink))]/[0.08] text-muted-ink opacity-60'
                )}
              >
                <ArrowUp className="h-4 w-4" strokeWidth={2} />
              </button>
            </div>
          </div>
        </div>
        <p className="mx-auto mt-2 max-w-[40ch] px-4 text-center text-[0.75rem] leading-snug text-muted-ink sm:max-w-md">
          AI companion, not a therapist. In a crisis, reach a helpline or someone you trust.
        </p>
      </div>
    </div>
  )
}

export default Composer

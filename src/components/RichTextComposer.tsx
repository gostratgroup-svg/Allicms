import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { BoldIcon, ItalicIcon, ListIcon, ListOrderedIcon, PencilIcon } from './icons'

type RichTextComposerProps = {
  value: string
  onChange: (value: string) => void
  onSave?: () => void
  onEdit?: () => void
  onComplete?: () => void
  disabled?: boolean
  readOnly?: boolean
  saving?: boolean
  placeholder?: string
  ariaLabel: string
  saveLabel?: string
  minHeight?: number
}

function renderInline(value: string): ReactNode[] {
  return value.split(/(\*\*.*?\*\*|\*[^*]+?\*|https?:\/\/[^\s]+)/g).filter(Boolean).map((part, index) => {
    if (part.startsWith('**') && part.endsWith('**')) return <strong key={`${part}-${index}`}>{part.slice(2, -2)}</strong>
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) return <em key={`${part}-${index}`}>{part.slice(1, -1)}</em>
    if (/^https?:\/\//.test(part)) return <a href={part} target="_blank" rel="noreferrer" key={`${part}-${index}`}>{part}</a>
    return part
  })
}

function FormattedNote({ value }: { value: string }) {
  return (
    <div className="rich-text-composer-preview">
      {value.split('\n').map((line, index) => {
        const bullet = line.match(/^[-•]\s+(.*)$/)
        const numbered = line.match(/^(\d+)\.\s+(.*)$/)
        if (bullet) return <div className="formatted-note-list-line" key={index}><span>•</span><p>{renderInline(bullet[1])}</p></div>
        if (numbered) return <div className="formatted-note-list-line" key={index}><span>{numbered[1]}.</span><p>{renderInline(numbered[2])}</p></div>
        return line ? <p key={index}>{renderInline(line)}</p> : <br key={index} />
      })}
    </div>
  )
}

function selectionWrapped(value: string, start: number, end: number, marker: string) {
  return start >= marker.length
    && value.slice(start - marker.length, start) === marker
    && value.slice(end, end + marker.length) === marker
}

function selectedLines(value: string, start: number, end: number) {
  const lineStart = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1
  const nextBreak = value.indexOf('\n', end)
  const lineEnd = nextBreak === -1 ? value.length : nextBreak
  return value.slice(lineStart, lineEnd).split('\n')
}

export function RichTextComposer({
  value,
  onChange,
  onEdit,
  onComplete,
  disabled = false,
  readOnly = false,
  saving = false,
  placeholder,
  ariaLabel,
  minHeight = 240,
}: RichTextComposerProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const [selection, setSelection] = useState({ start: 0, end: 0 })

  const syncSelection = () => {
    const textarea = textareaRef.current
    if (!textarea) return
    setSelection({ start: textarea.selectionStart, end: textarea.selectionEnd })
  }

  const resizeTextarea = () => {
    const textarea = textareaRef.current
    if (!textarea) return
    textarea.style.height = 'auto'
    textarea.style.height = `${Math.max(textarea.scrollHeight, minHeight)}px`
  }

  useLayoutEffect(() => {
    if (!readOnly) resizeTextarea()
  }, [minHeight, readOnly, value])

  useEffect(() => {
    if (!readOnly) textareaRef.current?.focus()
  }, [readOnly])

  const replaceSelection = (before: string, after = before, fallback = '') => {
    const textarea = textareaRef.current
    if (!textarea || disabled || readOnly) return
    const start = textarea.selectionStart
    const end = textarea.selectionEnd
    const selected = value.slice(start, end) || fallback
    const nextValue = `${value.slice(0, start)}${before}${selected}${after}${value.slice(end)}`
    onChange(nextValue)
    requestAnimationFrame(() => {
      textarea.focus()
      const nextStart = start + before.length
      textarea.setSelectionRange(nextStart, nextStart + selected.length)
      syncSelection()
    })
  }

  const formatLines = (ordered: boolean) => {
    const textarea = textareaRef.current
    if (!textarea || disabled || readOnly) return
    const start = textarea.selectionStart
    const end = textarea.selectionEnd
    const lineStart = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1
    const nextBreak = value.indexOf('\n', end)
    const lineEnd = nextBreak === -1 ? value.length : nextBreak
    const lines = value.slice(lineStart, lineEnd).split('\n')
    const formatted = lines.map((line, index) => `${ordered ? `${index + 1}.` : '-'} ${line.replace(/^(?:-|\d+\.)\s+/, '')}`).join('\n')
    onChange(`${value.slice(0, lineStart)}${formatted}${value.slice(lineEnd)}`)
    requestAnimationFrame(() => {
      textarea.focus()
      textarea.setSelectionRange(lineStart, lineStart + formatted.length)
      syncSelection()
    })
  }

  const lines = selectedLines(value, selection.start, selection.end)
  const boldActive = selectionWrapped(value, selection.start, selection.end, '**')
  const italicActive = !boldActive && selectionWrapped(value, selection.start, selection.end, '*')
  const bulletActive = lines.length > 0 && lines.every((line) => /^[-•]\s+/.test(line))
  const numberedActive = lines.length > 0 && lines.every((line) => /^\d+\.\s+/.test(line))

  return (
    <div className={`rich-text-composer${readOnly ? ' is-readonly' : ''}`}>
      <div className="rich-text-composer-toolbar" role="toolbar" aria-label="Text formatting">
        {!readOnly && (
          <div className="rich-text-composer-tools">
            <button
              type="button"
              className={boldActive ? 'is-active' : undefined}
              disabled={disabled}
              onClick={() => replaceSelection('**', '**', 'bold text')}
              aria-label="Bold"
              aria-pressed={boldActive}
              title="Bold"
            >
              <BoldIcon />
            </button>
            <button
              type="button"
              className={italicActive ? 'is-active' : undefined}
              disabled={disabled}
              onClick={() => replaceSelection('*', '*', 'italic text')}
              aria-label="Italic"
              aria-pressed={italicActive}
              title="Italic"
            >
              <ItalicIcon />
            </button>
            <button
              type="button"
              className={bulletActive ? 'is-active' : undefined}
              disabled={disabled}
              onClick={() => formatLines(false)}
              aria-label="Bulleted list"
              aria-pressed={bulletActive}
              title="Bulleted list"
            >
              <ListIcon />
            </button>
            <button
              type="button"
              className={numberedActive ? 'is-active' : undefined}
              disabled={disabled}
              onClick={() => formatLines(true)}
              aria-label="Numbered list"
              aria-pressed={numberedActive}
              title="Numbered list"
            >
              <ListOrderedIcon />
            </button>
          </div>
        )}
        {readOnly && (
          <div className="rich-text-composer-saved-actions">
            {onComplete && <button className="rich-text-composer-complete" type="button" disabled={disabled || saving} onClick={onComplete}>{saving ? 'Saving' : 'Complete'}</button>}
            {onEdit && <button className="rich-text-composer-edit" type="button" disabled={disabled} onClick={onEdit} aria-label="Edit note" title="Edit"><PencilIcon /></button>}
          </div>
        )}
      </div>
      {readOnly ? <FormattedNote value={value} /> : (
        <textarea
          ref={textareaRef}
          rows={8}
          value={value}
          disabled={disabled}
          placeholder={placeholder}
          aria-label={ariaLabel}
          onChange={(event) => onChange(event.target.value)}
          onSelect={syncSelection}
          onKeyUp={syncSelection}
          onClick={syncSelection}
        />
      )}
    </div>
  )
}

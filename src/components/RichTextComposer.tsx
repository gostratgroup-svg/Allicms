import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { BoldIcon, ItalicIcon, ListIcon, ListOrderedIcon, PencilIcon } from './icons'
import { editorHtmlToMarkdown, markdownToEditorHtml } from '../lib/noteMarkup'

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

function FormattedNote({ value }: { value: string }) {
  return <div className="rich-text-composer-preview" dangerouslySetInnerHTML={{ __html: markdownToEditorHtml(value) }} />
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
  const editorRef = useRef<HTMLDivElement>(null)
  const lastValueRef = useRef(value)
  const [active, setActive] = useState({ bold: false, italic: false, bullet: false, numbered: false })

  const syncActive = () => {
    setActive({
      bold: document.queryCommandState('bold'),
      italic: document.queryCommandState('italic'),
      bullet: document.queryCommandState('insertUnorderedList'),
      numbered: document.queryCommandState('insertOrderedList'),
    })
  }

  const emitChange = () => {
    const editor = editorRef.current
    if (!editor) return
    const next = editorHtmlToMarkdown(editor)
    lastValueRef.current = next
    onChange(next)
    syncActive()
  }

  useLayoutEffect(() => {
    const editor = editorRef.current
    if (!editor || readOnly) return
    if (value === lastValueRef.current && editor.innerHTML) return
    editor.innerHTML = markdownToEditorHtml(value)
    lastValueRef.current = value
  }, [readOnly, value])

  useEffect(() => {
    if (!readOnly) editorRef.current?.focus()
  }, [readOnly])

  const runCommand = (command: string) => {
    const editor = editorRef.current
    if (!editor || disabled || readOnly) return
    editor.focus()
    document.execCommand(command)
    emitChange()
  }

  return (
    <div className={`rich-text-composer${readOnly ? ' is-readonly' : ''}`}>
      {(!readOnly || onComplete || onEdit) && (
      <div className="rich-text-composer-toolbar" role="toolbar" aria-label="Text formatting">
        {!readOnly && (
          <div className="rich-text-composer-tools">
            <button type="button" className={active.bold ? 'is-active' : undefined} disabled={disabled} onMouseDown={(event) => event.preventDefault()} onClick={() => runCommand('bold')} aria-label="Bold" aria-pressed={active.bold} title="Bold">
              <BoldIcon />
            </button>
            <button type="button" className={active.italic ? 'is-active' : undefined} disabled={disabled} onMouseDown={(event) => event.preventDefault()} onClick={() => runCommand('italic')} aria-label="Italic" aria-pressed={active.italic} title="Italic">
              <ItalicIcon />
            </button>
            <button type="button" className={active.bullet ? 'is-active' : undefined} disabled={disabled} onMouseDown={(event) => event.preventDefault()} onClick={() => runCommand('insertUnorderedList')} aria-label="Bulleted list" aria-pressed={active.bullet} title="Bulleted list">
              <ListIcon />
            </button>
            <button type="button" className={active.numbered ? 'is-active' : undefined} disabled={disabled} onMouseDown={(event) => event.preventDefault()} onClick={() => runCommand('insertOrderedList')} aria-label="Numbered list" aria-pressed={active.numbered} title="Numbered list">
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
      )}
      {readOnly ? <FormattedNote value={value} /> : (
        <div
          ref={editorRef}
          className="rich-text-composer-editor"
          contentEditable={!disabled}
          role="textbox"
          aria-multiline="true"
          aria-label={ariaLabel}
          data-placeholder={placeholder}
          style={{ minHeight }}
          onInput={emitChange}
          onKeyUp={syncActive}
          onMouseUp={syncActive}
          onPaste={(event) => {
            event.preventDefault()
            const text = event.clipboardData.getData('text/plain')
            document.execCommand('insertText', false, text)
          }}
          suppressContentEditableWarning
        />
      )}
    </div>
  )
}

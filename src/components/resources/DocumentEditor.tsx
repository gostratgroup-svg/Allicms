import { EditorContent, useEditor } from '@tiptap/react'
import { Placeholder } from '@tiptap/extension-placeholder'
import { TableKit } from '@tiptap/extension-table'
import StarterKit from '@tiptap/starter-kit'
import { useEffect } from 'react'
import { sanitizeDocumentHtml } from '../../lib/documentHtml'

type DocumentEditorProps = {
  value: string
  jsonValue?: unknown
  onChange: (html: string, json: unknown) => void
  disabled?: boolean
}

function ToolbarButton({
  label,
  active,
  disabled,
  onClick,
}: {
  label: string
  active?: boolean
  disabled?: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      className={active ? 'is-active' : ''}
      disabled={disabled}
      onClick={onClick}
    >
      {label}
    </button>
  )
}

export function DocumentEditor({ value, jsonValue, onChange, disabled = false }: DocumentEditorProps) {
  const editor = useEditor({
    immediatelyRender: false,
    editable: !disabled,
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        code: false,
        codeBlock: false,
        blockquote: false,
        strike: false,
        underline: false,
        link: {
          openOnClick: false,
          autolink: true,
          defaultProtocol: 'https',
          HTMLAttributes: {
            rel: 'noopener noreferrer',
            target: '_blank',
          },
        },
      }),
      TableKit.configure({
        table: { resizable: false },
      }),
      Placeholder.configure({
        placeholder: 'Paste from Word or Google Docs, or start writing. Headings and lists are kept; fonts and colours are cleaned up.',
      }),
    ],
    content: jsonValue && typeof jsonValue === 'object' ? jsonValue : (value || '<p></p>'),
    editorProps: {
      attributes: {
        class: 'document-editor-surface',
        'aria-label': 'Document content',
      },
      transformPastedHTML: (html) => sanitizeDocumentHtml(html),
    },
    onUpdate: ({ editor: current }) => {
      onChange(sanitizeDocumentHtml(current.getHTML()), current.getJSON())
    },
  })

  useEffect(() => {
    if (!editor) return
    editor.setEditable(!disabled)
  }, [disabled, editor])

  useEffect(() => {
    if (!editor) return
    if (editor.isFocused) return
    const current = sanitizeDocumentHtml(editor.getHTML())
    const next = sanitizeDocumentHtml(value)
    if (current === next) return
    editor.commands.setContent(jsonValue && typeof jsonValue === 'object' ? jsonValue : (next || '<p></p>'), { emitUpdate: false })
  }, [editor, jsonValue, value])

  if (!editor) return <div className="document-editor is-loading">Preparing the document editor…</div>

  const setLink = () => {
    const previous = editor.getAttributes('link').href as string | undefined
    const entered = window.prompt('Link address', previous || 'https://')
    if (entered === null) return
    const href = entered.trim()
    if (!href) {
      editor.chain().focus().unsetLink().run()
      return
    }
    const safe = href.startsWith('https://') || href.startsWith('mailto:')
      ? href
      : `https://${href.replace(/^https?:\/\//, '')}`
    editor.chain().focus().setLink({ href: safe }).run()
  }

  return (
    <div className="document-editor">
      <div className="document-editor-toolbar" role="toolbar" aria-label="Document formatting">
        <ToolbarButton label="Heading" active={editor.isActive('heading', { level: 1 })} disabled={disabled} onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()} />
        <ToolbarButton label="Subheading" active={editor.isActive('heading', { level: 2 })} disabled={disabled} onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()} />
        <ToolbarButton label="Bold" active={editor.isActive('bold')} disabled={disabled} onClick={() => editor.chain().focus().toggleBold().run()} />
        <ToolbarButton label="Italic" active={editor.isActive('italic')} disabled={disabled} onClick={() => editor.chain().focus().toggleItalic().run()} />
        <ToolbarButton label="Bullets" active={editor.isActive('bulletList')} disabled={disabled} onClick={() => editor.chain().focus().toggleBulletList().run()} />
        <ToolbarButton label="Numbers" active={editor.isActive('orderedList')} disabled={disabled} onClick={() => editor.chain().focus().toggleOrderedList().run()} />
        <ToolbarButton label="Link" active={editor.isActive('link')} disabled={disabled} onClick={setLink} />
        <ToolbarButton label="Table" disabled={disabled} onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()} />
        <ToolbarButton label="Divider" disabled={disabled} onClick={() => editor.chain().focus().setHorizontalRule().run()} />
      </div>
      <EditorContent editor={editor} />
    </div>
  )
}

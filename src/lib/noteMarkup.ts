function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function renderInlineMarkdown(value: string) {
  return escapeHtml(value).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\*(.+?)\*/g, '<em>$1</em>')
}

export function markdownToEditorHtml(value: string) {
  const lines = value.split('\n')
  const html: string[] = []
  let listType: 'ul' | 'ol' | null = null

  const closeList = () => {
    if (!listType) return
    html.push(listType === 'ul' ? '</ul>' : '</ol>')
    listType = null
  }

  for (const line of lines) {
    const bullet = line.match(/^[-•]\s+(.*)$/)
    const numbered = line.match(/^\d+\.\s+(.*)$/)
    if (bullet) {
      if (listType !== 'ul') {
        closeList()
        html.push('<ul>')
        listType = 'ul'
      }
      html.push(`<li>${renderInlineMarkdown(bullet[1])}</li>`)
      continue
    }
    if (numbered) {
      if (listType !== 'ol') {
        closeList()
        html.push('<ol>')
        listType = 'ol'
      }
      html.push(`<li>${renderInlineMarkdown(numbered[1])}</li>`)
      continue
    }
    closeList()
    html.push(line ? `<p>${renderInlineMarkdown(line)}</p>` : '<p><br></p>')
  }
  closeList()
  return html.join('') || '<p><br></p>'
}

function serializeInline(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? ''
  if (!(node instanceof HTMLElement)) return ''
  const inner = Array.from(node.childNodes).map(serializeInline).join('')
  if (node.tagName === 'STRONG' || node.tagName === 'B') return inner ? `**${inner}**` : ''
  if (node.tagName === 'EM' || node.tagName === 'I') return inner ? `*${inner}*` : ''
  if (node.tagName === 'BR') return '\n'
  return inner
}

export function editorHtmlToMarkdown(root: HTMLElement) {
  const blocks: string[] = []

  const walk = (node: Node) => {
    if (!(node instanceof HTMLElement)) {
      const text = node.textContent?.replace(/\u00a0/g, ' ') ?? ''
      if (text) blocks.push(text)
      return
    }
    if (node.tagName === 'UL') {
      Array.from(node.children).forEach((child) => {
        blocks.push(`- ${serializeInline(child).trim()}`)
      })
      return
    }
    if (node.tagName === 'OL') {
      Array.from(node.children).forEach((child, index) => {
        blocks.push(`${index + 1}. ${serializeInline(child).trim()}`)
      })
      return
    }
    if (node.tagName === 'BR') {
      blocks.push('')
      return
    }
    if (node.tagName === 'P' || node.tagName === 'DIV') {
      const nestedLists = Array.from(node.children).filter((child) => child.tagName === 'UL' || child.tagName === 'OL')
      if (nestedLists.length) {
        Array.from(node.childNodes).forEach(walk)
        return
      }
      const text = serializeInline(node).replace(/\u00a0/g, ' ')
      blocks.push(text)
      return
    }
    const text = serializeInline(node).replace(/\u00a0/g, ' ')
    if (text) blocks.push(text)
  }

  Array.from(root.childNodes).forEach(walk)
  return blocks.join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+|\n+$/g, '')
}

export function renderFormattedNoteHtml(value: string) {
  return markdownToEditorHtml(value)
}

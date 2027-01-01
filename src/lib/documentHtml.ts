import DOMPurify from 'dompurify'

export const DOCUMENT_HTML_MAX_LENGTH = 250000
export const DOCUMENT_JSON_MAX_LENGTH = 400000

const ALLOWED_TAGS = new Set([
  'p',
  'br',
  'h1',
  'h2',
  'h3',
  'strong',
  'em',
  'ul',
  'ol',
  'li',
  'a',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
  'hr',
])

const VOID_TAGS = new Set(['br', 'hr'])

const DROP_WITH_CONTENT = /<(script|style|iframe|object|embed|link|meta|noscript|svg|math)(\s[^>]*)?>[\s\S]*?<\/\1>/gi

export const DOCUMENT_PURIFY_CONFIG = {
  ALLOWED_TAGS: Array.from(ALLOWED_TAGS),
  ALLOWED_ATTR: ['href', 'colspan', 'rowspan', 'rel', 'target'],
  ALLOW_DATA_ATTR: false,
  FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed', 'form', 'input', 'button'],
  FORBID_ATTR: ['style', 'class', 'id', 'src', 'srcset'],
}

function decodeBasicEntities(value: string) {
  return value
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
}

function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function safeHref(value: string) {
  const cleaned = decodeBasicEntities(value).replace(/[\u0000-\u001F\u007F]/g, '').trim()
  if (!cleaned) return ''
  if (/^https:\/\/[^\s"'<>]+$/i.test(cleaned)) return cleaned
  if (/^http:\/\/[^\s"'<>]+$/i.test(cleaned)) return `https://${cleaned.slice(7)}`
  if (/^mailto:[^\s"'<>]+$/i.test(cleaned)) return cleaned
  return ''
}

function readAttribute(attrs: string, name: string) {
  const pattern = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i')
  const match = attrs.match(pattern)
  return match ? (match[2] ?? match[3] ?? match[4] ?? '') : ''
}

function safeSpan(value: string) {
  const parsed = Number.parseInt(value, 10)
  if (!Number.isFinite(parsed) || parsed < 1 || parsed > 12) return ''
  return String(parsed)
}

function mapTag(tag: string) {
  if (tag === 'b') return 'strong'
  if (tag === 'i') return 'em'
  if (tag === 'h4' || tag === 'h5' || tag === 'h6') return 'h3'
  return tag
}

export function unwrapOfficePasteHtml(html: string) {
  return html
    .replace(/<!--\[if[\s\S]*?<!\[endif\]-->/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<b\b[^>]*\bid=["']docs-internal-guid-[^"']+["'][^>]*>([\s\S]*?)<\/b>/gi, '$1')
    .replace(/<p\b[^>]*\bclass=["'][^"']*MsoHeading1[^"']*["'][^>]*>/gi, '<h1>')
    .replace(/<p\b[^>]*\bclass=["'][^"']*MsoHeading2[^"']*["'][^>]*>/gi, '<h2>')
    .replace(/<p\b[^>]*\bclass=["'][^"']*MsoHeading3[^"']*["'][^>]*>/gi, '<h3>')
    .replace(/<\/?o:p\b[^>]*>/gi, '')
    .replace(/<\/?font\b[^>]*>/gi, '')
}

export function sanitizeDocumentHtmlFallback(html: string) {
  const prepared = unwrapOfficePasteHtml(html)
    .replace(DROP_WITH_CONTENT, '')
    .replace(/<\/?(script|style|iframe|object|embed|link|meta|noscript|svg|math)\b[^>]*>/gi, '')

  return prepared.replace(/<\/?([a-z0-9]+)([^>]*)>/gi, (match, rawTag: string, rawAttrs: string) => {
    const mapped = mapTag(rawTag.toLowerCase())
    if (!ALLOWED_TAGS.has(mapped)) return ''
    const closing = match.startsWith('</')
    if (closing) return VOID_TAGS.has(mapped) ? '' : `</${mapped}>`
    if (VOID_TAGS.has(mapped)) return `<${mapped}>`
    if (mapped === 'a') {
      const href = safeHref(readAttribute(rawAttrs, 'href'))
      return href
        ? `<a href="${escapeHtml(href)}" rel="noopener noreferrer" target="_blank">`
        : '<a>'
    }
    if (mapped === 'td' || mapped === 'th') {
      const colspan = safeSpan(readAttribute(rawAttrs, 'colspan'))
      const rowspan = safeSpan(readAttribute(rawAttrs, 'rowspan'))
      const extras = [
        colspan ? ` colspan="${colspan}"` : '',
        rowspan ? ` rowspan="${rowspan}"` : '',
      ].join('')
      return `<${mapped}${extras}>`
    }
    return `<${mapped}>`
  }).replace(/[^\S\n]{2,}/g, ' ').trim()
}

function sanitizeWithDomPurify(html: string) {
  if (typeof window === 'undefined') return ''
  return DOMPurify.sanitize(html, DOCUMENT_PURIFY_CONFIG)
}

export function sanitizeDocumentHtml(html: string) {
  const prepared = unwrapOfficePasteHtml(html ?? '')
  const purified = sanitizeWithDomPurify(prepared)
  const fallback = sanitizeDocumentHtmlFallback(prepared)
  const cleaned = (purified || fallback).slice(0, DOCUMENT_HTML_MAX_LENGTH)
  return cleaned.trim()
}

export function documentPlainText(html: string | null | undefined) {
  return decodeBasicEntities((html ?? '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim()
}

export function documentHasContent(html: string | null | undefined) {
  return documentPlainText(html).length > 0
}

export function serializeDocumentJson(value: unknown) {
  if (!value || typeof value !== 'object') return null
  try {
    const encoded = JSON.stringify(value)
    if (!encoded || encoded.length > DOCUMENT_JSON_MAX_LENGTH) return null
    return JSON.parse(encoded) as Record<string, unknown>
  } catch {
    return null
  }
}

export const FICTIONAL_DOCUMENT_HTML = [
  '<h1>Home programme: morning regulation</h1>',
  '<p>This sheet is for caregivers supporting <strong>Ami Cole</strong> before school. Keep the steps short and predictable.</p>',
  '<h2>Before leaving home</h2>',
  '<ul><li>Offer a drink of water</li><li>Do <em>five wall pushes</em></li><li>Pack the labelled sensory tool</li></ul>',
  '<h2>If the morning feels rushed</h2>',
  '<ol><li>Pause at the front door</li><li>Name one feeling word</li><li>Use the visual timetable together</li></ol>',
  '<hr>',
  '<h2>Weekly practice log</h2>',
  '<table><thead><tr><th>Day</th><th>Completed</th><th>Notes</th></tr></thead><tbody>',
  '<tr><td>Monday</td><td>Yes</td><td>Used the visual timetable</td></tr>',
  '<tr><td>Tuesday</td><td>Partly</td><td>Needed a quieter start</td></tr>',
  '</tbody></table>',
  '<p>Questions? Read the practice guide at <a href="https://harbourkids.example/morning-regulation">harbourkids.example/morning-regulation</a>.</p>',
].join('')

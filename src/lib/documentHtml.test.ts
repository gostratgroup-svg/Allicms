import assert from 'node:assert/strict'
import test from 'node:test'
import {
  documentHasContent,
  documentPlainText,
  sanitizeDocumentHtml,
  sanitizeDocumentHtmlFallback,
  unwrapOfficePasteHtml,
} from './documentHtml.ts'

test('paste sanitizer keeps headings and lists while stripping fonts and styles', () => {
  const pasted = `
    <b id="docs-internal-guid-123">
      <h1 style="font-family:Calibri;color:red">Home programme</h1>
      <p class="MsoNormal" style="margin:0;font-size:14pt"><span style="font-family:Comic Sans MS">Keep this sentence.</span></p>
      <ul><li style="mso-list:l0">Drink water</li></ul>
    </b>
  `
  const cleaned = sanitizeDocumentHtmlFallback(pasted)
  assert.match(cleaned, /<h1>Home programme<\/h1>/)
  assert.match(cleaned, /Keep this sentence/)
  assert.match(cleaned, /<ul><li>Drink water<\/li><\/ul>/)
  assert.equal(cleaned.includes('style='), false)
  assert.equal(cleaned.includes('font-family'), false)
  assert.equal(cleaned.includes('docs-internal-guid'), false)
})

test('sanitizer removes scripts, event handlers and unsafe links', () => {
  const cleaned = sanitizeDocumentHtmlFallback(`
    <p onclick="alert(1)">Safe text</p>
    <script>alert(1)</script>
    <a href="javascript:alert(1)">Bad link</a>
    <a href="https://harbourkids.example/guide">Good link</a>
    <img src="https://evil.example/x.png" onerror="alert(1)">
  `)
  assert.match(cleaned, /Safe text/)
  assert.match(cleaned, /href="https:\/\/harbourkids.example\/guide"/)
  assert.equal(cleaned.includes('<script'), false)
  assert.equal(cleaned.includes('onclick'), false)
  assert.equal(cleaned.includes('javascript:'), false)
  assert.equal(cleaned.includes('<img'), false)
})

test('word heading classes become real headings', () => {
  const unwrapped = unwrapOfficePasteHtml('<p class="MsoHeading2">Before school</p>')
  assert.match(unwrapped, /<h2>/)
})

test('plain text helpers ignore markup', () => {
  assert.equal(documentHasContent('<p><br></p>'), false)
  assert.equal(documentHasContent('<h1>Hello</h1>'), true)
  assert.equal(documentPlainText('<p>Drink <strong>water</strong></p>'), 'Drink water')
  assert.equal(sanitizeDocumentHtml('<p>Saved copy</p>').includes('Saved copy'), true)
})

import assert from 'node:assert/strict'
import test from 'node:test'
import { markdownToEditorHtml } from './noteMarkup.ts'

test('note markup renders bold and lists without showing markdown markers', () => {
  const html = markdownToEditorHtml('**practised turn-taking**\n- one\n1. two')
  assert.match(html, /<strong>practised turn-taking<\/strong>/)
  assert.match(html, /<ul><li>one<\/li><\/ul>/)
  assert.match(html, /<ol><li>two<\/li><\/ol>/)
  assert.doesNotMatch(html, /\*\*/)
})

test('note markup escapes raw html in stored notes', () => {
  const html = markdownToEditorHtml('<script>alert(1)</script>')
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/)
  assert.doesNotMatch(html, /<script>/)
})

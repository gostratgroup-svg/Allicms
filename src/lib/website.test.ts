import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeWebsite } from './website.ts'

test('normalises a bare domain by trimming and adding https', () => {
  assert.equal(normalizeWebsite('  www.gfisio.co.za  '), 'https://www.gfisio.co.za')
  assert.equal(normalizeWebsite('https://www.gfisio.co.za'), 'https://www.gfisio.co.za')
  assert.equal(normalizeWebsite('http://gfisio.co.za'), 'http://gfisio.co.za')
  assert.equal(normalizeWebsite('   '), '')
})

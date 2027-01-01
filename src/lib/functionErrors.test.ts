import assert from 'node:assert/strict'
import test from 'node:test'
import { FunctionsHttpError } from '@supabase/supabase-js'
import {
  GENERIC_FUNCTION_ERROR,
  friendlyOnboardingDbMessage,
  readFunctionInvokeError,
} from './functionErrors.ts'

test('reads the JSON message from a FunctionsHttpError body', async () => {
  const error = new FunctionsHttpError(new Response(JSON.stringify({
    error: 'invalid_password',
    message: 'Use at least 10 characters.',
  }), { status: 400, headers: { 'Content-Type': 'application/json' } }))

  assert.equal(await readFunctionInvokeError(error), 'Use at least 10 characters.')
})

test('falls back to text when the error body is not JSON', async () => {
  const error = new FunctionsHttpError(new Response('The invite could not be saved.', { status: 400 }))
  assert.equal(await readFunctionInvokeError(error), 'The invite could not be saved.')
})

test('never shows the generic non-2xx FunctionsHttpError message', async () => {
  const error = new FunctionsHttpError(new Response('', { status: 500 }))
  const message = await readFunctionInvokeError(error)
  assert.equal(message, GENERIC_FUNCTION_ERROR)
  assert.doesNotMatch(message, /non-2xx/i)
})

test('maps raw required-details database errors to friendly text', () => {
  assert.equal(
    friendlyOnboardingDbMessage('Complete the required practice details'),
    'Please complete the required practice details, including province.',
  )
  assert.equal(friendlyOnboardingDbMessage('province is required'), 'Please choose a province.')
  assert.equal(
    friendlyOnboardingDbMessage('Website must start with http:// or https://'),
    'Please enter a website such as https://www.example.co.za.',
  )
})

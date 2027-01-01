const NON_2XX_PATTERN = /non-2xx/i

export const GENERIC_FUNCTION_ERROR = 'Something went wrong saving your details. Please try again.'

type FunctionErrorBody = {
  error?: unknown
  message?: unknown
}

type FunctionErrorLike = {
  name?: string
  message?: string
  context?: {
    json?: () => Promise<unknown>
    text?: () => Promise<string>
    clone?: () => { json?: () => Promise<unknown>; text?: () => Promise<string> }
  }
}

export function friendlyOnboardingDbMessage(message: string) {
  const normalised = message.trim().toLowerCase()
  if (!normalised) return ''

  if (normalised.includes('province')) return 'Please choose a province.'
  if (normalised.includes('complete the required practice details')) {
    return 'Please complete the required practice details, including province.'
  }
  if (normalised.includes('valid practice email')) return 'Please enter a valid practice email.'
  if (normalised.includes('website must start')) {
    return 'Please enter a website such as https://www.example.co.za.'
  }
  if (normalised.includes('invite link is invalid')) return 'This invite link is invalid or has already been used.'
  if (normalised.includes('admin login is required')) return 'The admin login could not be created. Please try again.'

  return message.trim()
}

function isNon2xxMessage(message: string) {
  return NON_2XX_PATTERN.test(message)
}

function messageFromBody(body: unknown) {
  if (!body || typeof body !== 'object') return ''
  const message = (body as FunctionErrorBody).message
  return typeof message === 'string' ? message.trim() : ''
}

async function readErrorContext(context: FunctionErrorLike['context']) {
  if (!context) return ''

  const reader = typeof context.clone === 'function' ? context.clone() : context

  if (typeof reader.json === 'function') {
    try {
      const body = await reader.json()
      const message = messageFromBody(body)
      if (message) return message
      if (typeof body === 'string' && body.trim()) return body.trim()
    } catch {
      // Fall through to text when the body is not JSON.
    }
  }

  const textReader = typeof context.clone === 'function' ? context.clone() : context
  if (typeof textReader.text === 'function') {
    try {
      const text = (await textReader.text()).trim()
      if (!text) return ''
      try {
        const parsed = JSON.parse(text) as unknown
        return messageFromBody(parsed) || text
      } catch {
        return text
      }
    } catch {
      return ''
    }
  }

  return ''
}

export async function readFunctionInvokeError(error: unknown, fallback = GENERIC_FUNCTION_ERROR) {
  if (!error) return fallback

  const functionError = error as FunctionErrorLike
  const contextMessage = await readErrorContext(functionError.context)
  if (contextMessage && !isNon2xxMessage(contextMessage)) {
    return friendlyOnboardingDbMessage(contextMessage)
  }

  const rawMessage = typeof functionError.message === 'string' ? functionError.message.trim() : ''
  if (rawMessage && !isNon2xxMessage(rawMessage)) {
    return friendlyOnboardingDbMessage(rawMessage)
  }

  return fallback
}

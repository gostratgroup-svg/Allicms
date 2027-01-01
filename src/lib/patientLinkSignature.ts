const PNG_DATA_URL_PREFIX = 'data:image/png;base64,'
const MIN_SIGNATURE_CHARS = 120
const MAX_SIGNATURE_CHARS = 180000

export function isSignaturePngDataUrl(value: string | null | undefined): boolean {
  const signature = (value ?? '').trim()
  if (!signature.startsWith(PNG_DATA_URL_PREFIX)) return false
  if (signature.length < MIN_SIGNATURE_CHARS || signature.length > MAX_SIGNATURE_CHARS) return false
  const payload = signature.slice(PNG_DATA_URL_PREFIX.length)
  return /^[A-Za-z0-9+/]+={0,2}$/.test(payload)
}

export function signatureImageSrc(value: string | null | undefined): string {
  const signature = (value ?? '').trim()
  if (isSignaturePngDataUrl(signature)) return signature
  return ''
}

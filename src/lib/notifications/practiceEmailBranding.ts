const PRACTICE_LOGO_BUCKET = 'practice-assets'
export const PRACTICE_EMAIL_LOGO_TTL_SECONDS = 60 * 60 * 24 * 365
export const PRACTICE_EMAIL_LOGO_CID = 'practice-logo'
export const PRACTICE_EMAIL_LOGO_MAX_BYTES = 1_500_000
const MAX_EMAIL_URL_LENGTH = 4000

type BrandingStorage = {
  createSignedUrl: (path: string, expiresIn: number) => Promise<{ data: { signedUrl?: string } | null; error: { message: string } | null }>
  download?: (path: string) => Promise<{ data: Blob | null; error: { message: string } | null }>
}

type BrandingClient = {
  from: (table: string) => any
  storage: {
    from: (bucket: string) => BrandingStorage
  }
}

export type PracticeEmailBranding = {
  headerName: string
  logoUrl: string
  logoPath: string
  primaryColour: string
  secondaryColour: string
}

export type PracticeEmailLogoFile = {
  bytes: Uint8Array
  contentType: string
  filename: string
  width: number
  height: number
}

function cleanName(value: unknown) {
  return typeof value === 'string'
    ? value.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120)
    : ''
}

export function safeHttpsUrl(value: string) {
  const cleaned = value.replace(/[\u0000-\u001F\u007F]/g, '').trim()
  if (!cleaned || cleaned.length > MAX_EMAIL_URL_LENGTH) return ''
  return /^https:\/\/[^\s"'<>]+$/.test(cleaned) ? cleaned : ''
}

export function safeEmailImageSrc(value: string) {
  const cleaned = value.replace(/[\u0000-\u001F\u007F]/g, '').trim()
  if (cleaned === `cid:${PRACTICE_EMAIL_LOGO_CID}`) return cleaned
  return safeHttpsUrl(cleaned)
}

export function safeBrandColour(value: string | null | undefined) {
  const cleaned = (value ?? '').trim()
  return /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(cleaned) ? cleaned : ''
}

export function safePracticeLogoPath(value: string | null | undefined) {
  const cleaned = (value ?? '').replace(/[\u0000-\u001F\u007F]/g, '').trim()
  if (!cleaned || cleaned.includes('..') || cleaned.startsWith('/')) return ''
  return /^tenant\/[0-9a-f-]{36}\/practice-assets\/[0-9a-f-]{36}\/[A-Za-z0-9._-]+$/i.test(cleaned) ? cleaned : ''
}

export function absoluteSignedUrl(signedUrl: string, supabaseUrl?: string | null) {
  const cleaned = signedUrl.replace(/[\u0000-\u001F\u007F]/g, '').trim()
  if (!cleaned) return ''
  if (/^https:\/\//i.test(cleaned)) return safeHttpsUrl(cleaned)
  const origin = (supabaseUrl ?? '').replace(/\/$/, '')
  if (cleaned.startsWith('/') && /^https:\/\//i.test(origin)) {
    return safeHttpsUrl(`${origin}${cleaned}`)
  }
  return ''
}

export async function resolvePracticeEmailLogoUrl(
  supabase: BrandingClient,
  logoValue: string | null | undefined,
  supabaseUrl?: string | null,
) {
  const raw = (logoValue ?? '').trim()
  if (!raw) return ''
  const httpsUrl = safeHttpsUrl(raw)
  if (httpsUrl) return httpsUrl
  const objectPath = safePracticeLogoPath(raw)
  if (!objectPath) return ''
  const signed = await supabase.storage.from(PRACTICE_LOGO_BUCKET).createSignedUrl(objectPath, PRACTICE_EMAIL_LOGO_TTL_SECONDS)
  if (signed.error || !signed.data?.signedUrl) return ''
  return absoluteSignedUrl(signed.data.signedUrl, supabaseUrl)
}

export function readImageDimensions(bytes: Uint8Array) {
  if (bytes.length >= 24 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    const width = (bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19]
    const height = (bytes[20] << 24) | (bytes[21] << 16) | (bytes[22] << 8) | bytes[23]
    if (width > 0 && height > 0) return { width, height }
  }

  if (bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) break
      const marker = bytes[offset + 1]
      const size = (bytes[offset + 2] << 8) | bytes[offset + 3]
      if (marker >= 0xc0 && marker <= 0xc3) {
        const height = (bytes[offset + 5] << 8) | bytes[offset + 6]
        const width = (bytes[offset + 7] << 8) | bytes[offset + 8]
        if (width > 0 && height > 0) return { width, height }
      }
      if (size < 2) break
      offset += 2 + size
    }
  }

  return { width: 160, height: 48 }
}

function contentTypeForPath(path: string, fallback = 'image/png') {
  if (/\.jpe?g$/i.test(path)) return 'image/jpeg'
  if (/\.png$/i.test(path)) return 'image/png'
  return fallback
}

export async function downloadPracticeEmailLogo(
  supabase: BrandingClient,
  logoPath: string | null | undefined,
): Promise<PracticeEmailLogoFile | null> {
  const objectPath = safePracticeLogoPath(logoPath)
  if (!objectPath) return null
  const bucket = supabase.storage.from(PRACTICE_LOGO_BUCKET)
  if (typeof bucket.download !== 'function') return null
  // Call as a method so storage-js keeps its `this` binding.
  const result = await bucket.download(objectPath)
  if (result.error || !result.data) return null
  const bytes = new Uint8Array(await result.data.arrayBuffer())
  if (!bytes.byteLength || bytes.byteLength > PRACTICE_EMAIL_LOGO_MAX_BYTES) return null
  const dimensions = readImageDimensions(bytes)
  const filename = objectPath.split('/').pop() || 'practice-logo.png'
  return {
    bytes,
    contentType: contentTypeForPath(filename, result.data.type || 'image/png'),
    filename,
    width: dimensions.width,
    height: dimensions.height,
  }
}

export function scaleLogoForEmail(width: number, height: number, maxWidth = 160) {
  if (!width || !height) return { width: maxWidth, height: 48 }
  if (width <= maxWidth) return { width, height }
  return { width: maxWidth, height: Math.max(1, Math.round((height * maxWidth) / width)) }
}

export async function loadPracticeEmailBranding(
  supabase: BrandingClient,
  tenantId: string,
  fallbackName: string,
  supabaseUrl?: string | null,
): Promise<PracticeEmailBranding> {
  const [brandingResult, profileResult] = await Promise.all([
    supabase
      .from('practice_branding')
      .select('logo_url, primary_colour, secondary_colour, communication_branding_enabled')
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
      .limit(1)
      .maybeSingle(),
    supabase
      .from('practice_profiles')
      .select('trading_name, legal_name')
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
      .limit(1)
      .maybeSingle(),
  ])
  if (brandingResult.error) throw new Error(brandingResult.error.message)
  if (profileResult.error) throw new Error(profileResult.error.message)

  const branding = brandingResult.data ?? {}
  const profile = profileResult.data ?? {}
  const headerName = cleanName(profile.trading_name) || cleanName(profile.legal_name) || cleanName(fallbackName) || 'Your practice'
  const brandingEnabled = branding.communication_branding_enabled !== false
  const rawLogo = brandingEnabled && typeof branding.logo_url === 'string' ? branding.logo_url : ''
  const logoPath = brandingEnabled ? safePracticeLogoPath(rawLogo) : ''
  const logoUrl = brandingEnabled ? await resolvePracticeEmailLogoUrl(supabase, rawLogo, supabaseUrl) : ''
  const primaryColour = brandingEnabled ? safeBrandColour(typeof branding.primary_colour === 'string' ? branding.primary_colour : '') : ''
  const secondaryColour = brandingEnabled ? safeBrandColour(typeof branding.secondary_colour === 'string' ? branding.secondary_colour : '') : ''

  return { headerName, logoUrl, logoPath, primaryColour, secondaryColour }
}

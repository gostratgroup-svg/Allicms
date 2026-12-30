const PRACTICE_LOGO_BUCKET = 'practice-assets'
export const PRACTICE_EMAIL_LOGO_TTL_SECONDS = 60 * 60 * 24 * 365

type BrandingClient = {
  from: (table: string) => any
  storage: {
    from: (bucket: string) => {
      createSignedUrl: (path: string, expiresIn: number) => Promise<{ data: { signedUrl?: string } | null; error: { message: string } | null }>
    }
  }
}

export type PracticeEmailBranding = {
  headerName: string
  logoUrl: string
  primaryColour: string
}

function cleanName(value: unknown) {
  return typeof value === 'string'
    ? value.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120)
    : ''
}

export function safeHttpsUrl(value: string) {
  const cleaned = value.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 1000)
  return /^https:\/\/[^\s"'<>]+$/.test(cleaned) ? cleaned : ''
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

export async function resolvePracticeEmailLogoUrl(
  supabase: BrandingClient,
  logoValue: string | null | undefined,
) {
  const raw = (logoValue ?? '').trim()
  if (!raw) return ''
  const httpsUrl = safeHttpsUrl(raw)
  if (httpsUrl) return httpsUrl
  const objectPath = safePracticeLogoPath(raw)
  if (!objectPath) return ''
  const signed = await supabase.storage.from(PRACTICE_LOGO_BUCKET).createSignedUrl(objectPath, PRACTICE_EMAIL_LOGO_TTL_SECONDS)
  if (signed.error || !signed.data?.signedUrl) return ''
  return safeHttpsUrl(signed.data.signedUrl)
}

export async function loadPracticeEmailBranding(
  supabase: BrandingClient,
  tenantId: string,
  fallbackName: string,
): Promise<PracticeEmailBranding> {
  const [brandingResult, profileResult] = await Promise.all([
    supabase
      .from('practice_branding')
      .select('logo_url, primary_colour, communication_branding_enabled')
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
  const logoUrl = brandingEnabled
    ? await resolvePracticeEmailLogoUrl(supabase, typeof branding.logo_url === 'string' ? branding.logo_url : '')
    : ''
  const primaryColour = brandingEnabled ? safeBrandColour(typeof branding.primary_colour === 'string' ? branding.primary_colour : '') : ''

  return { headerName, logoUrl, primaryColour }
}

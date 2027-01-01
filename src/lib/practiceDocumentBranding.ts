import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from './database.types'
import { safeBrandColour, safeHttpsUrl, safePracticeLogoPath } from './notifications/practiceEmailBranding'
import { resolvePracticeLogoSrc } from './storageDocuments'

export type PracticeDocumentBranding = {
  practiceName: string
  logoUrl: string
  primaryColour: string
  secondaryColour: string
  accentColour: string
  address: string
  phone: string
  email: string
  website: string
  registrationNumber: string
  practiceNumber: string
}

export const ALLIDESK_SITE_URL = 'https://allidesk.co.za'
export const DEFAULT_DOCUMENT_PRIMARY = '#23176F'
export const DEFAULT_DOCUMENT_ACCENT = '#FF8247'

function cleanText(value: unknown, max = 180) {
  return typeof value === 'string'
    ? value.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)
    : ''
}

export function formatPracticeAddress(location: {
  address_line_1?: string | null
  address_line_2?: string | null
  suburb?: string | null
  city?: string | null
  province?: string | null
  postal_code?: string | null
  country?: string | null
} | null) {
  if (!location) return ''
  return [
    location.address_line_1,
    location.address_line_2,
    location.suburb,
    location.city,
    location.province,
    location.postal_code,
    location.country,
  ].map((part) => cleanText(part, 80)).filter(Boolean).join(', ')
}

export function fictionalPracticeDocumentBranding(): PracticeDocumentBranding {
  return {
    practiceName: 'Harbour Kids Therapy',
    logoUrl: 'data:image/svg+xml;utf8,' + encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="48" viewBox="0 0 160 48"><rect width="160" height="48" rx="8" fill="#1F6F6A"/><text x="14" y="30" fill="#ffffff" font-family="Arial, sans-serif" font-size="16" font-weight="700">Harbour Kids</text></svg>',
    ),
    primaryColour: '#1F6F6A',
    secondaryColour: '#F4EFE6',
    accentColour: '#E07A3D',
    address: '12 Harbour Road, Green Point, Cape Town, 8005, South Africa',
    phone: '021 555 0142',
    email: 'hello@harbourkids.example',
    website: 'https://harbourkids.example',
    registrationNumber: '2019/123456/07',
    practiceNumber: '0123456',
  }
}

export function publicDocumentBranding(input: Partial<PracticeDocumentBranding> | null | undefined): PracticeDocumentBranding {
  const branding = input ?? {}
  return {
    practiceName: cleanText(branding.practiceName, 120) || 'Your practice',
    logoUrl: typeof branding.logoUrl === 'string' && (
      safeHttpsUrl(branding.logoUrl)
      || branding.logoUrl.startsWith('data:image/')
      || branding.logoUrl.startsWith('http://localhost')
      || branding.logoUrl.startsWith('http://127.0.0.1')
    )
      ? branding.logoUrl
      : '',
    primaryColour: safeBrandColour(branding.primaryColour) || DEFAULT_DOCUMENT_PRIMARY,
    secondaryColour: safeBrandColour(branding.secondaryColour) || '#F4F2FB',
    accentColour: safeBrandColour(branding.accentColour) || DEFAULT_DOCUMENT_ACCENT,
    address: cleanText(branding.address, 240),
    phone: cleanText(branding.phone, 40),
    email: cleanText(branding.email, 120),
    website: safeHttpsUrl(branding.website ?? '') || cleanText(branding.website, 180),
    registrationNumber: cleanText(branding.registrationNumber, 60),
    practiceNumber: cleanText(branding.practiceNumber, 40),
  }
}

export async function loadPracticeDocumentBranding(
  client: SupabaseClient<Database>,
  tenantId: string,
  fallbackName: string,
): Promise<PracticeDocumentBranding> {
  const [brandingResult, profileResult, locationResult, therapistResult] = await Promise.all([
    client
      .from('practice_branding')
      .select('logo_url, primary_colour, secondary_colour, accent_colour, patient_facing_display_name, document_branding_enabled')
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
      .limit(1)
      .maybeSingle(),
    client
      .from('practice_profiles')
      .select('trading_name, legal_name, main_email, main_phone, website, business_registration_number')
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
      .limit(1)
      .maybeSingle(),
    client
      .from('practice_locations')
      .select('address_line_1, address_line_2, suburb, city, province, postal_code, country, contact_email, contact_phone, is_main_location, is_active')
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
      .eq('is_active', true)
      .order('is_main_location', { ascending: false })
      .limit(1)
      .maybeSingle(),
    client
      .from('therapist_profiles')
      .select('practice_number')
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
      .eq('is_active', true)
      .not('practice_number', 'is', null)
      .limit(1)
      .maybeSingle(),
  ])

  if (brandingResult.error) throw new Error(brandingResult.error.message)
  if (profileResult.error) throw new Error(profileResult.error.message)
  if (locationResult.error) throw new Error(locationResult.error.message)
  if (therapistResult.error) throw new Error(therapistResult.error.message)

  const branding = brandingResult.data
  const profile = profileResult.data
  const location = locationResult.data
  const brandingEnabled = branding?.document_branding_enabled !== false
  const logoUrl = brandingEnabled ? await resolvePracticeLogoSrc(client, branding?.logo_url) : ''
  const website = cleanText(profile?.website, 180)

  return publicDocumentBranding({
    practiceName: cleanText(branding?.patient_facing_display_name, 120)
      || cleanText(profile?.trading_name, 120)
      || cleanText(profile?.legal_name, 120)
      || cleanText(fallbackName, 120),
    logoUrl,
    primaryColour: brandingEnabled ? branding?.primary_colour ?? '' : '',
    secondaryColour: brandingEnabled ? branding?.secondary_colour ?? '' : '',
    accentColour: brandingEnabled ? branding?.accent_colour ?? '' : '',
    address: formatPracticeAddress(location),
    phone: cleanText(profile?.main_phone, 40) || cleanText(location?.contact_phone, 40),
    email: cleanText(profile?.main_email, 120) || cleanText(location?.contact_email, 120),
    website: website.startsWith('http') ? website : (website ? `https://${website}` : ''),
    registrationNumber: cleanText(profile?.business_registration_number, 60),
    practiceNumber: cleanText(therapistResult.data?.practice_number, 40),
  })
}

export function isSafeLogoPath(value: string | null | undefined) {
  return Boolean(safePracticeLogoPath(value) || safeHttpsUrl(value ?? ''))
}

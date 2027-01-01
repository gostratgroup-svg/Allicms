import { createClient } from 'npm:@supabase/supabase-js@2.110.0'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
}

type SharedResourceRow = {
  id: string
  tenant_id: string
  title: string
  resource_type: string
  description: string | null
  body_text: string | null
  body_html: string | null
  source_url: string | null
  original_filename: string | null
  content_type: string | null
  storage_bucket: string | null
  storage_path: string | null
  is_active: boolean
  deleted_at: string | null
}

const ALLOWED_TAGS = new Set([
  'p', 'br', 'h1', 'h2', 'h3', 'strong', 'em', 'ul', 'ol', 'li', 'a',
  'table', 'thead', 'tbody', 'tr', 'th', 'td', 'hr',
])

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  })
}

async function sha256Hex(value: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

function readToken(request: Request) {
  const url = new URL(request.url)
  const queryToken = (url.searchParams.get('token') ?? '').trim().toLowerCase()
  if (queryToken) return queryToken
  const parts = url.pathname.split('/').filter(Boolean)
  return (parts[parts.length - 1] ?? '').trim().toLowerCase()
}

function isSafeHttpsUrl(value: string | null) {
  if (!value) return false
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'https:'
  } catch {
    return false
  }
}

function cleanText(value: unknown, max = 180) {
  return typeof value === 'string'
    ? value.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)
    : ''
}

function safeBrandColour(value: unknown) {
  const cleaned = typeof value === 'string' ? value.trim() : ''
  return /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(cleaned) ? cleaned : ''
}

function safeLogoPath(value: string) {
  const cleaned = value.replace(/[\u0000-\u001F\u007F]/g, '').trim()
  if (!cleaned || cleaned.includes('..') || cleaned.startsWith('/')) return ''
  return /^tenant\/[0-9a-f-]{36}\/practice-assets\/[0-9a-f-]{36}\/[A-Za-z0-9._-]+$/i.test(cleaned) ? cleaned : ''
}

function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function safeHref(value: string) {
  const cleaned = value.replace(/[\u0000-\u001F\u007F]/g, '').trim()
  if (/^https:\/\/[^\s"'<>]+$/i.test(cleaned)) return cleaned
  if (/^mailto:[^\s"'<>]+$/i.test(cleaned)) return cleaned
  return ''
}

function readAttribute(attrs: string, name: string) {
  const pattern = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i')
  const match = attrs.match(pattern)
  return match ? (match[2] ?? match[3] ?? match[4] ?? '') : ''
}

function sanitizeDocumentHtml(html: string) {
  const prepared = (html ?? '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|iframe|object|embed|link|meta|noscript|svg|math)(\s[^>]*)?>[\s\S]*?<\/\1>/gi, '')
    .replace(/<\/?(script|style|iframe|object|embed|link|meta|noscript|svg|math)\b[^>]*>/gi, '')

  return prepared.replace(/<\/?([a-z0-9]+)([^>]*)>/gi, (match, rawTag: string, rawAttrs: string) => {
    const tag = rawTag.toLowerCase() === 'b' ? 'strong' : rawTag.toLowerCase() === 'i' ? 'em' : rawTag.toLowerCase()
    if (!ALLOWED_TAGS.has(tag)) return ''
    if (match.startsWith('</')) return tag === 'br' || tag === 'hr' ? '' : `</${tag}>`
    if (tag === 'br' || tag === 'hr') return `<${tag}>`
    if (tag === 'a') {
      const href = safeHref(readAttribute(rawAttrs, 'href'))
      return href ? `<a href="${escapeHtml(href)}" rel="noopener noreferrer" target="_blank">` : '<a>'
    }
    return `<${tag}>`
  }).trim().slice(0, 250000)
}

function formatAddress(location: Record<string, unknown> | null) {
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

async function loadPublicBranding(
  supabase: ReturnType<typeof createClient>,
  tenantId: string,
  supabaseUrl: string,
) {
  const [brandingResult, profileResult, locationResult, therapistResult] = await Promise.all([
    supabase
      .from('practice_branding')
      .select('logo_url, primary_colour, secondary_colour, accent_colour, patient_facing_display_name, document_branding_enabled')
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
      .limit(1)
      .maybeSingle(),
    supabase
      .from('practice_profiles')
      .select('trading_name, legal_name, main_email, main_phone, website, business_registration_number')
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
      .limit(1)
      .maybeSingle(),
    supabase
      .from('practice_locations')
      .select('address_line_1, address_line_2, suburb, city, province, postal_code, country, contact_email, contact_phone, is_main_location')
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
      .eq('is_active', true)
      .order('is_main_location', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from('therapist_profiles')
      .select('practice_number')
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
      .eq('is_active', true)
      .not('practice_number', 'is', null)
      .limit(1)
      .maybeSingle(),
  ])

  const branding = (brandingResult.data ?? {}) as Record<string, unknown>
  const profile = (profileResult.data ?? {}) as Record<string, unknown>
  const location = (locationResult.data ?? null) as Record<string, unknown> | null
  const brandingEnabled = branding.document_branding_enabled !== false
  const rawLogo = brandingEnabled && typeof branding.logo_url === 'string' ? branding.logo_url.trim() : ''
  let logoUrl = isSafeHttpsUrl(rawLogo) ? rawLogo : ''
  const logoPath = brandingEnabled ? safeLogoPath(rawLogo) : ''
  if (!logoUrl && logoPath) {
    const signed = await supabase.storage.from('practice-assets').createSignedUrl(logoPath, 60 * 60)
    const signedUrl = signed.data?.signedUrl ?? ''
    if (signedUrl.startsWith('https://')) logoUrl = signedUrl
    else if (signedUrl.startsWith('/')) logoUrl = `${supabaseUrl.replace(/\/$/, '')}${signedUrl}`
  }

  const website = cleanText(profile.website, 180)
  return {
    practiceName: cleanText(branding.patient_facing_display_name, 120)
      || cleanText(profile.trading_name, 120)
      || cleanText(profile.legal_name, 120)
      || 'Your practice',
    logoUrl,
    primaryColour: brandingEnabled ? safeBrandColour(branding.primary_colour) : '',
    secondaryColour: brandingEnabled ? safeBrandColour(branding.secondary_colour) : '',
    accentColour: brandingEnabled ? safeBrandColour(branding.accent_colour) : '',
    address: formatAddress(location),
    phone: cleanText(profile.main_phone, 40) || cleanText(location?.contact_phone, 40),
    email: cleanText(profile.main_email, 120) || cleanText(location?.contact_email, 120),
    website: website.startsWith('https://') ? website : (website ? `https://${website.replace(/^https?:\/\//, '')}` : ''),
    registrationNumber: cleanText(profile.business_registration_number, 60),
    practiceNumber: cleanText((therapistResult.data as { practice_number?: string } | null)?.practice_number, 40),
  }
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }
  if (request.method !== 'GET') {
    return json({ ok: false, error: 'method_not_allowed' }, 405)
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
  if (!supabaseUrl || !serviceRoleKey) {
    return json({ ok: false, error: 'share_not_configured' }, 503)
  }

  const token = readToken(request)
  if (!/^[a-f0-9]{64}$/.test(token)) {
    return json({ ok: false, error: 'not_found' }, 404)
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const tokenHash = await sha256Hex(token)
  const lookup = await supabase
    .from('practice_resources')
    .select('id, tenant_id, title, resource_type, description, body_text, body_html, source_url, original_filename, content_type, storage_bucket, storage_path, is_active, deleted_at')
    .eq('share_token_hash', tokenHash)
    .is('deleted_at', null)
    .eq('is_active', true)
    .maybeSingle()

  if (lookup.error) {
    console.error(JSON.stringify({ function: 'resource-share', error: 'lookup_failed' }))
    return json({ ok: false, error: 'temporarily_unavailable' }, 503)
  }

  const resource = lookup.data as SharedResourceRow | null
  if (!resource) {
    return json({ ok: false, error: 'not_found' }, 404)
  }

  if (resource.resource_type === 'file') {
    if (resource.storage_bucket !== 'practice-resources' || !resource.storage_path) {
      return json({ ok: false, error: 'not_found' }, 404)
    }

    const signed = await supabase.storage
      .from('practice-resources')
      .createSignedUrl(resource.storage_path, 120, {
        download: resource.original_filename ?? undefined,
      })

    if (signed.error || !signed.data?.signedUrl) {
      console.error(JSON.stringify({ function: 'resource-share', error: 'signed_url_failed' }))
      return json({ ok: false, error: 'temporarily_unavailable' }, 503)
    }

    return json({
      ok: true,
      resource_type: 'file',
      title: resource.title,
      description: resource.description,
      original_filename: resource.original_filename,
      content_type: resource.content_type,
      url: signed.data.signedUrl,
    })
  }

  if (resource.resource_type === 'link' || resource.resource_type === 'video') {
    if (!isSafeHttpsUrl(resource.source_url)) {
      return json({ ok: false, error: 'not_found' }, 404)
    }
    return json({
      ok: true,
      resource_type: resource.resource_type,
      title: resource.title,
      description: resource.description,
      url: resource.source_url,
    })
  }

  if (resource.resource_type === 'document') {
    const branding = await loadPublicBranding(supabase, resource.tenant_id, supabaseUrl)
    return json({
      ok: true,
      resource_type: 'document',
      title: resource.title,
      description: resource.description,
      body_html: sanitizeDocumentHtml(resource.body_html ?? ''),
      branding,
    })
  }

  return json({
    ok: true,
    resource_type: 'list',
    title: resource.title,
    description: resource.description,
    body_text: resource.body_text ?? '',
  })
})

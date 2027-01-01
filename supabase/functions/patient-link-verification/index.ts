import { createClient } from 'npm:@supabase/supabase-js@2.110.0'
import { resolveInvoiceRecipient, resolveNotificationRecipient, type BookingContactEmail } from '../../../src/lib/notifications/bookingContact.ts'
import { fromHeader, renderBrandedEmail } from '../../../src/lib/notifications/emailLayout.ts'
import {
  PRACTICE_EMAIL_LOGO_CID,
  downloadPracticeEmailLogo,
  loadPracticeEmailBranding,
  scaleLogoForEmail,
  type PracticeEmailLogoFile,
} from '../../../src/lib/notifications/practiceEmailBranding.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

type ChallengeResult = {
  ok?: boolean
  created?: boolean
  rate_limited?: boolean
  retry_after_seconds?: number
  challenge_id?: string
  expires_at?: string
  tenant_id?: string
  patient_id?: string
  responsible_party_id?: string | null
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }
  if (request.method !== 'POST') {
    return json({ error: 'method_not_allowed' }, 405)
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
  if (!supabaseUrl || !serviceRoleKey) {
    return json({ error: 'verification_not_configured' }, 503)
  }

  let body: { public_identifier?: string; delivery_method?: string } = {}
  try {
    body = await request.json()
  } catch {
    return json({ requested: false, error: 'invalid_request' }, 400)
  }

  const publicIdentifier = (body.public_identifier ?? '').trim()
  if (!/^[A-Za-z0-9_-]{6,128}$/.test(publicIdentifier)) {
    return json(genericAccepted(), 200)
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const resendApiKey = await loadResendApiKey(supabase)
  const dryRun = !resendApiKey
  const verificationCode = sixDigitCode()
  const ipHash = await sha256Hex(clientIp(request))

  const challengeResult = await supabase.rpc('begin_patient_link_email_challenge', {
    target_public_identifier: publicIdentifier,
    verification_code_input: verificationCode,
    ip_hash_input: ipHash,
    expires_in_minutes: 10,
  })
  if (challengeResult.error) {
    console.error(JSON.stringify({ function: 'patient-link-verification', error: 'challenge_failed' }))
    return json({ requested: false, error: 'temporarily_unavailable' }, 503)
  }

  const challenge = (challengeResult.data ?? {}) as ChallengeResult
  if (challenge.rate_limited) {
    return json({
      requested: false,
      rate_limited: true,
      retry_after_seconds: challenge.retry_after_seconds ?? 60,
    }, 429)
  }

  if (!challenge.created || !challenge.challenge_id || !challenge.tenant_id || !challenge.patient_id) {
    return json(genericAccepted(), 200)
  }

  try {
    const destination = await resolveDestination(supabase, challenge.tenant_id, challenge.patient_id, challenge.responsible_party_id ?? null)
    if (!destination.email) {
      await supabase.rpc('revoke_patient_link_email_challenge', { target_challenge_id: challenge.challenge_id })
      return json(genericAccepted(), 200)
    }

    const practice = await loadPractice(supabase, challenge.tenant_id)
    const loadedBranding = await loadPracticeEmailBranding(supabase, challenge.tenant_id, practice.practiceName, supabaseUrl)
    const inlineLogo = loadedBranding.logoPath
      ? await downloadPracticeEmailLogo(supabase, loadedBranding.logoPath)
      : null
    const scaledLogo = inlineLogo ? scaleLogoForEmail(inlineLogo.width, inlineLogo.height) : null
    const branding = {
      headerName: loadedBranding.headerName,
      logoUrl: inlineLogo ? `cid:${PRACTICE_EMAIL_LOGO_CID}` : loadedBranding.logoUrl,
      primaryColour: loadedBranding.primaryColour,
      secondaryColour: loadedBranding.secondaryColour,
      logoWidth: scaledLogo?.width,
      logoHeight: scaledLogo?.height,
    }
    const expiresLabel = formatExpiry(challenge.expires_at ?? '', practice.timeZone)
    const rendered = renderBrandedEmail({
      kind: 'patient_link_verification',
      practiceName: practice.practiceName,
      merge: {
        practice_name: practice.practiceName,
        verification_code: verificationCode,
        code_expires_at: expiresLabel,
      },
      branding,
    })

    if (dryRun) {
      console.log(JSON.stringify({
        dry_run: true,
        function: 'patient-link-verification',
        challenge_id: challenge.challenge_id,
        to: destination.email,
        from: fromHeader(practice.practiceName),
        reply_to: practice.replyTo,
        subject: rendered.subject,
        text: rendered.text,
        verification_code: verificationCode,
        expires_at: challenge.expires_at,
      }))
    } else {
      await sendWithResend(resendApiKey, {
        from: fromHeader(practice.practiceName),
        to: destination.email,
        replyTo: practice.replyTo,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
        inlineLogo,
      })
    }

    return json({
      requested: true,
      challenge_id: challenge.challenge_id,
      expires_at: challenge.expires_at,
      delivery_method: 'email',
      delivery_status: dryRun ? 'dry_run' : 'sent',
    }, 200)
  } catch (error) {
    await supabase.rpc('revoke_patient_link_email_challenge', { target_challenge_id: challenge.challenge_id })
    console.error(JSON.stringify({
      function: 'patient-link-verification',
      error: error instanceof Error ? error.message.slice(0, 200) : 'send_failed',
    }))
    return json({ requested: false, error: 'temporarily_unavailable' }, 503)
  }
})

function genericAccepted() {
  return {
    requested: true,
    challenge_id: crypto.randomUUID(),
    expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
    delivery_method: 'email',
  }
}

function sixDigitCode() {
  const bytes = new Uint32Array(1)
  crypto.getRandomValues(bytes)
  return String(bytes[0] % 1_000_000).padStart(6, '0')
}

function clientIp(request: Request) {
  const forwarded = request.headers.get('x-forwarded-for') ?? ''
  const first = forwarded.split(',')[0]?.trim()
  return first || request.headers.get('cf-connecting-ip') || request.headers.get('x-real-ip') || 'unknown'
}

async function sha256Hex(value: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function resolveDestination(
  supabase: ReturnType<typeof createClient>,
  tenantId: string,
  patientId: string,
  responsiblePartyId: string | null,
) {
  const [patientResult, contactResult] = await Promise.all([
    supabase.from('patients').select('email, patient_type').eq('id', patientId).eq('tenant_id', tenantId).is('deleted_at', null).maybeSingle(),
    supabase.from('responsible_parties').select('id, email, is_billing_contact, is_primary, relationship_to_patient').eq('tenant_id', tenantId).eq('patient_id', patientId).is('deleted_at', null),
  ])
  if (patientResult.error) throw new Error(patientResult.error.message)
  if (contactResult.error) throw new Error(contactResult.error.message)

  const contacts = ((contactResult.data ?? []) as Array<{
    id: string
    email: string | null
    is_billing_contact: boolean
    is_primary: boolean
    relationship_to_patient: string | null
  }>).map((contact) => ({
    id: contact.id,
    email: contact.email,
    isBillingContact: contact.is_billing_contact,
    isPrimary: contact.is_primary,
    relationship: contact.relationship_to_patient,
  })) satisfies BookingContactEmail[]

  if (responsiblePartyId) {
    const grantContact = contacts.find((contact) => contact.id === responsiblePartyId && contact.email)
    if (grantContact?.email) return { email: grantContact.email.trim() }
  }

  const patient = patientResult.data as { email?: string | null; patient_type?: string | null } | null
  const recipient = resolveNotificationRecipient(
    { email: patient?.email ?? null, patientType: patient?.patient_type ?? null },
    contacts,
  )
  if (recipient.email) return { email: recipient.email }

  const invoiceRecipient = resolveInvoiceRecipient(
    { email: patient?.email ?? null, patientType: patient?.patient_type ?? null },
    contacts,
  )
  return { email: invoiceRecipient.email }
}

async function loadPractice(supabase: ReturnType<typeof createClient>, tenantId: string) {
  const [profileResult, brandingResult, mainLocationResult] = await Promise.all([
    supabase.from('practice_profiles').select('trading_name, legal_name, main_email, default_time_zone').eq('tenant_id', tenantId).is('deleted_at', null).limit(1).maybeSingle(),
    supabase.from('practice_branding').select('patient_facing_display_name').eq('tenant_id', tenantId).is('deleted_at', null).limit(1).maybeSingle(),
    supabase.from('practice_locations').select('contact_email').eq('tenant_id', tenantId).eq('is_main_location', true).is('deleted_at', null).limit(1).maybeSingle(),
  ])
  const firstError = [profileResult.error, brandingResult.error, mainLocationResult.error].find(Boolean)
  if (firstError) throw new Error(firstError.message)

  const profile = profileResult.data as { trading_name?: string | null; legal_name?: string | null; main_email?: string | null; default_time_zone?: string | null } | null
  const branding = brandingResult.data as { patient_facing_display_name?: string | null } | null
  const mainLocation = mainLocationResult.data as { contact_email?: string | null } | null
  return {
    practiceName: cleanName(branding?.patient_facing_display_name) || cleanName(profile?.trading_name) || cleanName(profile?.legal_name) || 'Your practice',
    replyTo: firstValidEmail(profile?.main_email) ?? firstValidEmail(mainLocation?.contact_email),
    timeZone: profile?.default_time_zone || 'Africa/Johannesburg',
  }
}

function formatExpiry(value: string, timeZone: string) {
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return '10 minutes from now'
  return new Intl.DateTimeFormat('en-ZA', {
    timeZone: timeZone || 'Africa/Johannesburg',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(parsed)
}

async function loadResendApiKey(supabase: ReturnType<typeof createClient>) {
  const envKey = (Deno.env.get('RESEND_API_KEY') ?? '').trim()
  if (envKey) return envKey
  const vault = await supabase.rpc('get_notifications_worker_secrets')
  const row = Array.isArray(vault.data) ? vault.data[0] : vault.data
  return typeof row?.resend_api_key === 'string' ? row.resend_api_key.trim() : ''
}

function bytesToBase64(bytes: Uint8Array) {
  let binary = ''
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte)
  })
  return btoa(binary)
}

async function sendWithResend(apiKey: string, message: { from: string; to: string; replyTo: string | null; subject: string; html: string; text: string; inlineLogo?: PracticeEmailLogoFile | null }) {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: message.from,
      to: [message.to],
      reply_to: message.replyTo || undefined,
      subject: message.subject,
      html: message.html,
      text: message.text,
      attachments: message.inlineLogo
        ? [{
          filename: message.inlineLogo.filename,
          content: bytesToBase64(message.inlineLogo.bytes),
          content_type: message.inlineLogo.contentType,
          content_id: PRACTICE_EMAIL_LOGO_CID,
        }]
        : undefined,
    }),
  })
  if (!response.ok) throw new Error(`resend_${response.status}`)
}

function firstValidEmail(value: string | null | undefined) {
  const trimmed = value?.trim() ?? ''
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed) ? trimmed : null
}

function cleanName(value: string | null | undefined) {
  return value?.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) ?? ''
}

function json(body: unknown, status: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

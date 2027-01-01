import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.110.0'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

type Body = {
  action?: string
  token?: string
  password?: string
  details?: Record<string, unknown>
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function passwordError(password: string) {
  if (password.length < 10) return 'Use at least 10 characters.'
  if (!/[a-z]/.test(password)) return 'Include at least one lowercase letter.'
  if (!/[A-Z]/.test(password)) return 'Include at least one uppercase letter.'
  if (!/[0-9]/.test(password)) return 'Include at least one number.'
  return ''
}

function normalizeWebsite(value: unknown) {
  const trimmed = typeof value === 'string' ? value.trim() : ''
  if (!trimmed) return ''
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) return trimmed
  return `https://${trimmed.replace(/^\/+/, '')}`
}

function normalizePracticeDetails(details: Record<string, unknown> | undefined) {
  const next = { ...(details ?? {}) }
  if ('website' in next) next.website = normalizeWebsite(next.website)
  delete next.vat_number
  return next
}

async function findAuthUserIdByEmail(admin: SupabaseClient, email: string) {
  for (let page = 1; page <= 10; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 })
    if (error) throw error
    const match = data.users.find((user) => (user.email ?? '').toLowerCase() === email)
    if (match) return match.id
    if (data.users.length < 200) break
  }
  return null
}

async function ensureLogin(admin: SupabaseClient, email: string, password: string, fullName: string) {
  const existingId = await findAuthUserIdByEmail(admin, email)
  if (existingId) {
    const { data: memberships, error } = await admin
      .from('tenant_users')
      .select('id')
      .eq('profile_id', existingId)
      .is('deleted_at', null)
      .limit(1)
    if (error) throw error
    if ((memberships ?? []).length > 0) {
      throw new Error('This email already belongs to an AlliDesk login. Sign in, or use a different practice email.')
    }
    const updated = await admin.auth.admin.updateUserById(existingId, {
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName },
    })
    if (updated.error) throw updated.error
    return existingId
  }

  const created = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName },
  })
  if (created.error || !created.data.user?.id) {
    throw new Error(created.error?.message || 'The admin login could not be created.')
  }
  return created.data.user.id
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
  if (!supabaseUrl || !serviceRoleKey) {
    return json({ error: 'function_not_configured', message: 'Practice onboarding is not configured on the server.' }, 503)
  }

  let body: Body
  try {
    body = await request.json() as Body
  } catch {
    return json({ error: 'invalid_json', message: 'The request could not be read.' }, 400)
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const action = (body.action ?? '').trim()
  const token = (body.token ?? '').trim()
  const password = body.password ?? ''

  try {
    if (action === 'complete_practice') {
      const policy = passwordError(password)
      if (policy) return json({ error: 'invalid_password', message: policy }, 400)

      const invite = await admin.rpc('get_practice_onboarding_invite', { raw_token: token })
      if (invite.error) throw invite.error
      const inviteData = invite.data as { ok?: boolean; contact_email?: string; contact_name?: string | null; reason?: string } | null
      if (!inviteData?.ok || !inviteData.contact_email) {
        return json({
          error: 'invalid_invite',
          message: inviteData?.reason === 'completed'
            ? 'This practice has already finished its details. Sign in with the password you chose.'
            : 'This invite link is invalid or has already been used.',
        }, 400)
      }

      const profileId = await ensureLogin(admin, inviteData.contact_email.toLowerCase(), password, inviteData.contact_name || 'Practice admin')
      const completed = await admin.rpc('complete_practice_onboarding_details', {
        raw_token: token,
        profile_id_input: profileId,
        details_input: normalizePracticeDetails(body.details),
      })
      if (completed.error) {
        return json({ error: 'details_rejected', message: completed.error.message }, 400)
      }
      return json({ ok: true, email: inviteData.contact_email })
    }

    if (action === 'complete_staff') {
      const policy = passwordError(password)
      if (policy) return json({ error: 'invalid_password', message: policy }, 400)

      const invite = await admin.rpc('get_practice_staff_invite', { raw_token: token })
      if (invite.error) throw invite.error
      const inviteData = invite.data as { ok?: boolean; email?: string; full_name?: string } | null
      if (!inviteData?.ok || !inviteData.email) {
        return json({ error: 'invalid_invite', message: 'This staff invite is invalid or has already been used.' }, 400)
      }

      const profileId = await ensureLogin(admin, inviteData.email.toLowerCase(), password, inviteData.full_name || 'Staff member')
      const completed = await admin.rpc('complete_practice_staff_invite', {
        raw_token: token,
        profile_id_input: profileId,
      })
      if (completed.error) return json({ error: 'invite_rejected', message: completed.error.message }, 400)
      return json({ ok: true, email: inviteData.email })
    }

    return json({ error: 'unknown_action', message: 'Use complete_practice or complete_staff.' }, 400)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Onboarding could not be finished.'
    return json({ error: 'onboarding_failed', message }, 400)
  }
})

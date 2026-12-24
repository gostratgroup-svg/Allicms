import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.110.0'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const allowedRoles = new Set(['admin', 'therapist', 'receptionist', 'finance'])

type InviteBody = {
  action?: string
  tenant_id?: string
  email?: string
  full_name?: string
  role?: string
  profile_id?: string
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function isEmailConfigError(message: string) {
  const normalised = message.toLowerCase()
  return (
    normalised.includes('error sending')
    || normalised.includes('smtp')
    || normalised.includes('email')
    || normalised.includes('invite')
    || normalised.includes('not configured')
    || normalised.includes('unable to send')
  )
}

async function findAuthUserIdByEmail(admin: SupabaseClient, email: string) {
  const perPage = 200
  for (let page = 1; page <= 10; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage })
    if (error) throw error
    const match = data.users.find((user) => (user.email ?? '').toLowerCase() === email)
    if (match) return match.id
    if (data.users.length < perPage) break
  }
  return null
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  if (request.method !== 'POST') {
    return json({ error: 'method_not_allowed', message: 'Use POST for Super Admin user support actions.' }, 405)
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? ''
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return json({ error: 'function_not_configured', message: 'Super Admin user support is not configured on the server.' }, 503)
  }

  const authHeader = request.headers.get('Authorization') ?? ''
  if (!authHeader.toLowerCase().startsWith('bearer ')) {
    return json({ error: 'unauthorized', message: 'Sign in as Super Admin to continue.' }, 401)
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const { data: userData, error: userError } = await userClient.auth.getUser()
  if (userError || !userData.user) {
    return json({ error: 'unauthorized', message: 'Sign in as Super Admin to continue.' }, 401)
  }

  const { data: isSuperAdmin, error: superAdminError } = await userClient.rpc('is_super_admin')
  if (superAdminError || isSuperAdmin !== true) {
    return json({ error: 'forbidden', message: 'Only Super Admin can add users or send password resets.' }, 403)
  }

  const { data: profile, error: profileError } = await userClient
    .from('profiles')
    .select('id, is_super_admin, deleted_at')
    .eq('id', userData.user.id)
    .maybeSingle()

  if (profileError || !profile || profile.is_super_admin !== true || profile.deleted_at) {
    return json({ error: 'forbidden', message: 'Only Super Admin can add users or send password resets.' }, 403)
  }

  let body: InviteBody
  try {
    body = await request.json() as InviteBody
  } catch {
    return json({ error: 'invalid_json', message: 'The request body could not be read.' }, 400)
  }

  const action = (body.action ?? '').trim()
  const tenantId = (body.tenant_id ?? '').trim()
  if (!tenantId) {
    return json({ error: 'missing_tenant', message: 'Choose a practice before continuing.' }, 400)
  }

  try {
    if (action === 'invite') {
      return await inviteUser(userClient, adminClient, body, tenantId)
    }
    if (action === 'password_reset') {
      return await sendPasswordReset(userClient, adminClient, body, tenantId)
    }
    return json({ error: 'unknown_action', message: 'Use invite or password_reset.' }, 400)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Super Admin user support failed.'
    return json({ error: 'support_action_failed', message }, 500)
  }
})

async function inviteUser(
  userClient: SupabaseClient,
  adminClient: SupabaseClient,
  body: InviteBody,
  tenantId: string,
) {
  const email = (body.email ?? '').trim().toLowerCase()
  const fullName = (body.full_name ?? '').trim()
  const role = (body.role ?? '').trim()

  if (!email || !email.includes('@')) {
    return json({ error: 'invalid_email', message: 'Enter a valid staff email address.' }, 400)
  }
  if (!fullName) {
    return json({ error: 'missing_name', message: 'Enter the staff member’s full name.' }, 400)
  }
  if (!allowedRoles.has(role)) {
    return json({ error: 'invalid_role', message: 'Choose admin, therapist, receptionist, or finance.' }, 400)
  }

  const redirectTo = Deno.env.get('ALLIDESK_APP_URL') ?? undefined
  let profileId: string | null = null
  let inviteStatus = 'invited'
  let emailSent = false
  let emailMessage = 'Invitation email sent.'

  const existingUserId = await findAuthUserIdByEmail(adminClient, email)
  if (existingUserId) {
    profileId = existingUserId
    inviteStatus = 'attached_existing'
    emailMessage = 'This email already had an AlliDesk login, so the person was added to the practice.'
  } else {
    const inviteResult = await adminClient.auth.admin.inviteUserByEmail(email, {
      data: { full_name: fullName, invited_role: role, tenant_id: tenantId },
      redirectTo,
    })

    if (inviteResult.data.user?.id) {
      profileId = inviteResult.data.user.id
      inviteStatus = 'invited'
      emailSent = true
    } else {
      const inviteErrorMessage = inviteResult.error?.message ?? 'Invitation email could not be sent.'
      const created = await adminClient.auth.admin.createUser({
        email,
        email_confirm: true,
        user_metadata: { full_name: fullName, invited_role: role, tenant_id: tenantId },
      })

      if (created.error || !created.data.user?.id) {
        const createdExistingId = await findAuthUserIdByEmail(adminClient, email)
        if (!createdExistingId) {
          return json({
            error: 'invite_failed',
            message: created.error?.message || inviteErrorMessage,
          }, 400)
        }
        profileId = createdExistingId
        inviteStatus = 'attached_existing'
        emailMessage = 'The login already existed, so the person was added to the practice.'
      } else {
        profileId = created.data.user.id
        inviteStatus = 'created_without_email'
        emailSent = false
        emailMessage = isEmailConfigError(inviteErrorMessage)
          ? 'The staff login was created, but the invitation email could not be sent. Use Send Password Reset after email is configured, or ask the person to use Forgot Password.'
          : `The staff login was created, but the invitation email could not be sent: ${inviteErrorMessage}`
      }
    }
  }

  if (!profileId) {
    return json({ error: 'invite_failed', message: 'The staff login could not be created.' }, 500)
  }

  const { data: attached, error: attachError } = await userClient.rpc('super_admin_attach_invited_user', {
    p_tenant_id: tenantId,
    p_profile_id: profileId,
    p_email: email,
    p_full_name: fullName,
    p_role: role,
    p_invite_status: inviteStatus,
  })

  if (attachError) {
    return json({ error: 'membership_failed', message: attachError.message }, 400)
  }

  return json({
    ok: true,
    action: 'invite',
    email_sent: emailSent,
    invite_status: inviteStatus,
    message: emailMessage,
    membership: attached,
  })
}

async function sendPasswordReset(
  userClient: SupabaseClient,
  adminClient: SupabaseClient,
  body: InviteBody,
  tenantId: string,
) {
  const profileId = (body.profile_id ?? '').trim()
  const emailFromBody = (body.email ?? '').trim().toLowerCase()

  const { data: detail, error: detailError } = await userClient.rpc('super_admin_get_tenant_detail', {
    p_tenant_id: tenantId,
  })
  if (detailError) {
    return json({ error: 'tenant_lookup_failed', message: detailError.message }, 400)
  }

  const staff = Array.isArray((detail as { staff?: unknown })?.staff)
    ? ((detail as { staff: Array<{ profile_id?: string; email?: string | null; is_active?: boolean }> }).staff)
    : []
  const member = staff.find((item) => (
    (profileId && item.profile_id === profileId)
    || (emailFromBody && (item.email ?? '').toLowerCase() === emailFromBody)
  ))

  if (!member?.email) {
    return json({ error: 'staff_not_found', message: 'That staff member is not part of this practice.' }, 404)
  }

  const redirectTo = Deno.env.get('ALLIDESK_APP_URL')
    ? `${Deno.env.get('ALLIDESK_APP_URL')!.replace(/\/$/, '')}/reset-password`
    : undefined

  const resetResult = await adminClient.auth.resetPasswordForEmail(member.email, {
    redirectTo,
  })

  let emailSent = !resetResult.error
  let message = 'Password reset email sent.'
  let resetStatus = 'sent'

  if (resetResult.error) {
    const generated = await adminClient.auth.admin.generateLink({
      type: 'recovery',
      email: member.email,
      options: redirectTo ? { redirectTo } : undefined,
    })

    if (generated.error) {
      await userClient.rpc('super_admin_write_audit_log', {
        p_action: 'password_reset_sent',
        p_tenant_id: tenantId,
        p_target_profile_id: member.profile_id ?? null,
        p_metadata: {
          email: member.email,
          reset_status: 'failed',
          email_error: resetResult.error.message,
        },
      })
      return json({
        error: 'password_reset_failed',
        message: 'The password reset email could not be sent. Check that Auth email is configured, then try again.',
        email_sent: false,
      }, 400)
    }

    emailSent = false
    resetStatus = 'link_generated_email_unavailable'
    message = 'A recovery link was created, but the reset email could not be sent. Configure Auth email, then send the reset again. The recovery link is not shown here.'
  }

  const { error: auditError } = await userClient.rpc('super_admin_write_audit_log', {
    p_action: 'password_reset_sent',
    p_tenant_id: tenantId,
    p_target_profile_id: member.profile_id ?? null,
    p_metadata: {
      email: member.email,
      reset_status: resetStatus,
      email_sent: emailSent,
    },
  })

  if (auditError) {
    return json({ error: 'audit_failed', message: auditError.message }, 500)
  }

  return json({
    ok: true,
    action: 'password_reset',
    email_sent: emailSent,
    reset_status: resetStatus,
    message,
  })
}

import { createClient } from 'npm:@supabase/supabase-js@2.110.0'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
}

type SharedResourceRow = {
  id: string
  title: string
  resource_type: string
  description: string | null
  body_text: string | null
  source_url: string | null
  original_filename: string | null
  content_type: string | null
  storage_bucket: string | null
  storage_path: string | null
  is_active: boolean
  deleted_at: string | null
}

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
    .select('id, title, resource_type, description, body_text, source_url, original_filename, content_type, storage_bucket, storage_path, is_active, deleted_at')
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

  return json({
    ok: true,
    resource_type: 'list',
    title: resource.title,
    description: resource.description,
    body_text: resource.body_text ?? '',
  })
})

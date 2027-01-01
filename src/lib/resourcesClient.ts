import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from './database.types'
import {
  documentHasContent,
  documentPlainText,
  sanitizeDocumentHtml,
  serializeDocumentJson,
} from './documentHtml'
import {
  isResourceType,
  normalizeHttpsUrl,
  parseTags,
  RESOURCE_MAX_FILE_BYTES,
  type PracticeResource,
  type ResourceDraft,
  type ResourceType,
} from './resources'

type ResourceRow = Database['public']['Tables']['practice_resources']['Row']

const RESOURCE_SELECT = `
  id,
  tenant_id,
  title,
  resource_type,
  description,
  category,
  tags,
  body_text,
  body_html,
  body_json,
  source_url,
  storage_bucket,
  storage_path,
  original_filename,
  content_type,
  file_size_bytes,
  share_token,
  is_active,
  archived_at,
  created_by_profile_id,
  created_at,
  updated_at
`

function asResource(row: ResourceRow, createdByName?: string | null): PracticeResource {
  return {
    ...row,
    resource_type: isResourceType(row.resource_type) ? row.resource_type : 'file',
    tags: row.tags ?? [],
    body_html: row.body_html ?? null,
    body_json: row.body_json ?? null,
    created_by_name: createdByName ?? null,
  }
}

async function loadCreatorNames(
  client: SupabaseClient<Database>,
  profileIds: string[],
) {
  const uniqueIds = Array.from(new Set(profileIds.filter(Boolean)))
  if (!uniqueIds.length) return new Map<string, string>()

  const result = await client
    .from('profiles')
    .select('id, first_name, last_name, email')
    .in('id', uniqueIds)

  const names = new Map<string, string>()
  for (const profile of result.data ?? []) {
    const fullName = [profile.first_name, profile.last_name].filter(Boolean).join(' ').trim()
    names.set(profile.id, fullName || profile.email || 'Practice staff')
  }
  return names
}

export async function loadPracticeResources(
  client: SupabaseClient<Database>,
  tenantId: string,
) {
  const result = await client
    .from('practice_resources')
    .select(RESOURCE_SELECT)
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
    .order('created_at', { ascending: false })

  if (result.error) throw result.error

  const rows = (result.data ?? []) as ResourceRow[]
  const names = await loadCreatorNames(
    client,
    rows.map((row) => row.created_by_profile_id).filter((id): id is string => Boolean(id)),
  )

  return rows.map((row) => asResource(row, row.created_by_profile_id ? names.get(row.created_by_profile_id) : null))
}

function draftPayload(draft: ResourceDraft) {
  const resourceType = draft.resource_type
  return {
    title: draft.title.trim(),
    resource_type: resourceType,
    description: draft.description.trim() || null,
    category: draft.category.trim() || null,
    tags: parseTags(draft.tags),
    body_text: resourceType === 'list'
      ? draft.body_text.trim()
      : resourceType === 'document'
        ? documentPlainText(draft.body_html).slice(0, 20000)
        : null,
    body_html: resourceType === 'document' ? sanitizeDocumentHtml(draft.body_html) : null,
    body_json: resourceType === 'document' ? serializeDocumentJson(draft.body_json) : null,
    source_url: resourceType === 'link' || resourceType === 'video' ? normalizeHttpsUrl(draft.source_url) : null,
  }
}

export function validateResourceDraft(draft: ResourceDraft, file: File | null, isEditing: boolean) {
  if (!draft.title.trim()) return 'Enter a title.'
  if (draft.resource_type === 'list' && !draft.body_text.trim()) return 'Write the list or notes patients should see.'
  if (draft.resource_type === 'document' && !documentHasContent(draft.body_html)) return 'Write the document patients should see.'
  if (draft.resource_type === 'link' || draft.resource_type === 'video') {
    const url = normalizeHttpsUrl(draft.source_url)
    if (!url.startsWith('https://')) return 'Enter a full https:// link.'
  }
  if (draft.resource_type === 'file' && !isEditing && !file) return 'Choose a file to upload.'
  if (file && file.size > RESOURCE_MAX_FILE_BYTES) return 'Files must be 20 MB or smaller.'
  return ''
}

export async function savePracticeResource(
  client: SupabaseClient<Database>,
  input: {
    tenantId: string
    resource?: PracticeResource | null
    draft: ResourceDraft
    file?: File | null
    profileId: string
  },
) {
  const payload = draftPayload(input.draft)

  if (input.resource) {
    const updateResult = await client
      .from('practice_resources')
      .update({
        title: payload.title,
        resource_type: payload.resource_type,
        description: payload.description,
        category: payload.category,
        tags: payload.tags,
        body_text: payload.body_text,
        body_html: payload.body_html,
        body_json: payload.body_json as Json | null,
        source_url: payload.source_url,
        updated_by_profile_id: input.profileId,
      })
      .eq('id', input.resource.id)
      .eq('tenant_id', input.tenantId)
      .select(RESOURCE_SELECT)
      .single()

    if (updateResult.error) throw updateResult.error
    return asResource(updateResult.data as ResourceRow)
  }

  const resourceId = crypto.randomUUID()
  const createResult = await client.rpc('create_practice_resource', {
    target_tenant_id: input.tenantId,
    title_input: payload.title,
    resource_type_input: payload.resource_type,
    description_input: payload.description,
    category_input: payload.category,
    tags_input: payload.tags,
    body_text_input: payload.body_text,
    body_html_input: payload.body_html,
    body_json_input: payload.body_json as Json | null,
    source_url_input: payload.source_url,
    original_filename_input: input.file?.name ?? null,
    content_type_input: input.file?.type || (input.file ? 'application/octet-stream' : null),
    file_size_bytes_input: input.file?.size ?? null,
    resource_id_input: resourceId,
  })

  if (createResult.error) throw createResult.error
  const created = createResult.data as ResourceRow | null
  if (!created) throw new Error('The resource could not be created.')

  if (payload.resource_type === 'file' && input.file && created.storage_path) {
    const uploadResult = await client.storage
      .from('practice-resources')
      .upload(created.storage_path, input.file, {
        contentType: input.file.type || undefined,
        upsert: false,
      })

    if (uploadResult.error) {
      await client.rpc('archive_practice_resource', { target_resource_id: created.id })
      throw uploadResult.error
    }
  }

  return asResource(created)
}

export async function deletePracticeResource(
  client: SupabaseClient<Database>,
  resourceId: string,
) {
  const result = await client.rpc('delete_practice_resource', {
    target_resource_id: resourceId,
  })
  if (result.error) throw result.error
  return result.data as ResourceRow
}

export async function archivePracticeResource(
  client: SupabaseClient<Database>,
  resourceId: string,
) {
  const result = await client.rpc('archive_practice_resource', {
    target_resource_id: resourceId,
  })
  if (result.error) throw result.error
  return result.data as ResourceRow
}

export async function restorePracticeResource(
  client: SupabaseClient<Database>,
  resourceId: string,
  tenantId: string,
  profileId: string,
) {
  const result = await client
    .from('practice_resources')
    .update({
      is_active: true,
      archived_at: null,
      archived_by_profile_id: null,
      updated_by_profile_id: profileId,
    })
    .eq('id', resourceId)
    .eq('tenant_id', tenantId)
    .select(RESOURCE_SELECT)
    .single()

  if (result.error) throw result.error
  return asResource(result.data as ResourceRow)
}

export async function createStaffResourceFileUrl(
  client: SupabaseClient<Database>,
  resource: PracticeResource,
) {
  if (!resource.storage_bucket || !resource.storage_path) {
    throw new Error('This file is not available.')
  }
  const result = await client.storage
    .from(resource.storage_bucket)
    .createSignedUrl(resource.storage_path, 300)
  if (result.error) throw result.error
  return result.data.signedUrl
}

export function resourceShareFunctionUrl(token: string) {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim().replace(/\/$/, '')
  if (!supabaseUrl) return ''
  return `${supabaseUrl}/functions/v1/resource-share?token=${encodeURIComponent(token)}`
}

export type SharedResourcePayload = {
  ok: boolean
  error?: string
  resource_type?: ResourceType
  title?: string
  description?: string | null
  body_text?: string | null
  body_html?: string | null
  branding?: {
    practiceName?: string
    logoUrl?: string
    primaryColour?: string
    secondaryColour?: string
    accentColour?: string
    address?: string
    phone?: string
    email?: string
    website?: string
    registrationNumber?: string
    practiceNumber?: string
  } | null
  original_filename?: string | null
  content_type?: string | null
  url?: string
}

export async function fetchSharedResource(token: string): Promise<SharedResourcePayload> {
  const functionUrl = resourceShareFunctionUrl(token)
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim()
  if (!functionUrl || !anonKey) {
    return { ok: false, error: 'share_not_configured' }
  }

  const response = await fetch(functionUrl, {
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${anonKey}`,
    },
  })

  const payload = await response.json().catch(() => ({ ok: false, error: 'not_found' })) as SharedResourcePayload
  if (!response.ok) return { ok: false, error: payload.error || 'not_found' }
  return payload
}

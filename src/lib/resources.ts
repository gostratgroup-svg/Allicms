export const RESOURCE_TYPES = ['file', 'link', 'video', 'list', 'document'] as const
export type ResourceType = (typeof RESOURCE_TYPES)[number]

export const CREATABLE_RESOURCE_TYPES = ['document', 'file', 'link', 'video'] as const
export type CreatableResourceType = (typeof CREATABLE_RESOURCE_TYPES)[number]

export const RESOURCE_TYPE_LABELS: Record<ResourceType, string> = {
  file: 'File',
  link: 'Link',
  video: 'Video',
  list: 'List',
  document: 'Document',
}

export type ResourceSortKey = 'title' | 'updated'
export type ResourceSortDirection = 'asc' | 'desc'

export const RESOURCE_FILE_ACCEPT = [
  '.pdf',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.txt',
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
].join(',')

export const RESOURCE_MAX_FILE_BYTES = 20 * 1024 * 1024

export type PracticeResource = {
  id: string
  tenant_id: string
  title: string
  resource_type: ResourceType
  description: string | null
  category: string | null
  tags: string[]
  body_text: string | null
  body_html: string | null
  body_json: unknown
  source_url: string | null
  storage_bucket: string | null
  storage_path: string | null
  original_filename: string | null
  content_type: string | null
  file_size_bytes: number | null
  share_token: string
  is_active: boolean
  archived_at: string | null
  created_by_profile_id: string | null
  created_at: string
  updated_at: string
  created_by_name?: string | null
}

export type ShareableResource = {
  id: string
  title: string
  resource_type: ResourceType
  description?: string | null
  shareUrl: string
}

export type ResourceDraft = {
  title: string
  resource_type: ResourceType
  description: string
  category: string
  tags: string
  body_text: string
  body_html: string
  body_json: unknown
  source_url: string
}

export const emptyResourceDraft: ResourceDraft = {
  title: '',
  resource_type: 'file',
  description: '',
  category: '',
  tags: '',
  body_text: '',
  body_html: '',
  body_json: null,
  source_url: '',
}

export function isResourceType(value: string): value is ResourceType {
  return RESOURCE_TYPES.includes(value as ResourceType)
}

export function parseTags(value: string) {
  return Array.from(new Set(
    value
      .split(',')
      .map((tag) => tag.trim())
      .filter(Boolean),
  )).slice(0, 12)
}

export function formatTags(tags: string[] | null | undefined) {
  return (tags ?? []).join(', ')
}

export function normalizeHttpsUrl(value: string) {
  const trimmed = value.trim()
  if (!trimmed) return ''
  if (/^https:\/\//i.test(trimmed)) return trimmed
  if (/^http:\/\//i.test(trimmed)) return `https://${trimmed.slice(7)}`
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return ''
  return `https://${trimmed.replace(/^\/+/, '')}`
}

export function isSafeHttpsUrl(value: string | null | undefined) {
  if (!value) return false
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'https:'
  } catch {
    return false
  }
}

export function youtubeVideoId(url: string | null | undefined) {
  if (!url) return ''
  try {
    const parsed = new URL(url)
    const host = parsed.hostname.replace(/^www\./, '')
    if (host === 'youtu.be') return parsed.pathname.split('/').filter(Boolean)[0] ?? ''
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
      if (parsed.pathname.startsWith('/embed/')) return parsed.pathname.split('/')[2] ?? ''
      if (parsed.pathname.startsWith('/shorts/')) return parsed.pathname.split('/')[2] ?? ''
      return parsed.searchParams.get('v') ?? ''
    }
  } catch {
    return ''
  }
  return ''
}

export function videoThumbnailUrl(url: string | null | undefined) {
  const youtubeId = youtubeVideoId(url)
  if (youtubeId && /^[A-Za-z0-9_-]{6,20}$/.test(youtubeId)) {
    return `https://img.youtube.com/vi/${youtubeId}/hqdefault.jpg`
  }
  return ''
}

export function resourceSharePath(token: string) {
  return `/r/${token}`
}

export function getResourceShareUrl(
  resource: Pick<PracticeResource, 'resource_type' | 'source_url' | 'share_token'>,
  appOrigin = typeof window === 'undefined' ? '' : window.location.origin,
) {
  if (resource.resource_type === 'link' || resource.resource_type === 'video') {
    return resource.source_url ?? ''
  }
  const origin = appOrigin.replace(/\/$/, '')
  return `${origin}${resourceSharePath(resource.share_token)}`
}

export function toShareableResource(
  resource: PracticeResource,
  appOrigin?: string,
): ShareableResource {
  return {
    id: resource.id,
    title: resource.title,
    resource_type: resource.resource_type,
    description: resource.description,
    shareUrl: getResourceShareUrl(resource, appOrigin),
  }
}

export function resourceMatchesQuery(resource: PracticeResource, query: string) {
  const needle = query.trim().toLowerCase()
  if (!needle) return true
  return [
    resource.title,
    resource.description ?? '',
    resource.category ?? '',
    resource.original_filename ?? '',
    resource.source_url ?? '',
    resource.body_text ?? '',
    resource.body_html ?? '',
    ...(resource.tags ?? []),
  ].some((value) => value.toLowerCase().includes(needle))
}

export function filterResources(
  resources: PracticeResource[],
  options: { query?: string; type?: ResourceType | 'all'; status?: 'active' | 'archived' | 'all' },
) {
  return resources.filter((resource) => {
    if (options.type && options.type !== 'all' && resource.resource_type !== options.type) return false
    if (options.status === 'active' && !resource.is_active) return false
    if (options.status === 'archived' && resource.is_active) return false
    return resourceMatchesQuery(resource, options.query ?? '')
  })
}

export function resourceFilterTypes(resources: Array<Pick<PracticeResource, 'resource_type'>>): ResourceType[] {
  const types: ResourceType[] = [...CREATABLE_RESOURCE_TYPES]
  if (resources.some((resource) => resource.resource_type === 'list')) types.push('list')
  return types
}

export function sortResources(
  resources: PracticeResource[],
  key: ResourceSortKey,
  direction: ResourceSortDirection,
) {
  const factor = direction === 'asc' ? 1 : -1
  return [...resources].sort((left, right) => {
    if (key === 'title') {
      return factor * left.title.localeCompare(right.title, 'en', { sensitivity: 'base' })
    }
    return factor * left.updated_at.localeCompare(right.updated_at)
  })
}

export function visibleResourceTags(tags: string[] | null | undefined, limit = 2) {
  const all = tags ?? []
  return {
    shown: all.slice(0, limit),
    extra: Math.max(0, all.length - limit),
  }
}

export function listBodyToDocumentHtml(title: string, body: string | null | undefined) {
  const parts: string[] = []
  const heading = title.trim()
  if (heading) parts.push(`<h1>${escapeHtml(heading)}</h1>`)

  let listOpen = false
  for (const line of parseListLines(body)) {
    const kind = listLineKind(line)
    if (kind === 'check' || kind === 'bullet') {
      if (!listOpen) {
        parts.push('<ul>')
        listOpen = true
      }
      const text = listLineText(line)
      const prefix = kind === 'check' ? (listLineChecked(line) ? '☑ ' : '☐ ') : ''
      parts.push(`<li>${escapeHtml(`${prefix}${text}`)}</li>`)
      continue
    }

    if (listOpen) {
      parts.push('</ul>')
      listOpen = false
    }
    if (line.trim()) parts.push(`<p>${escapeHtml(line.trim())}</p>`)
  }
  if (listOpen) parts.push('</ul>')
  return parts.join('')
}

export function documentDraftFromList(resource: PracticeResource): ResourceDraft {
  return {
    title: resource.title,
    resource_type: 'document',
    description: resource.description ?? '',
    category: resource.category ?? '',
    tags: formatTags(resource.tags),
    body_text: '',
    body_html: listBodyToDocumentHtml(resource.title, resource.body_text),
    body_json: null,
    source_url: '',
  }
}

function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

export function renderResourcesEmailHtml(resources: ShareableResource[]) {
  const items = resources
    .filter((resource) => isSafeHttpsUrl(resource.shareUrl) || resource.shareUrl.startsWith('http://localhost') || resource.shareUrl.startsWith('http://127.0.0.1'))
    .map((resource) => {
      const title = escapeHtml(resource.title.trim() || 'Resource')
      const href = escapeHtml(resource.shareUrl)
      const description = resource.description?.trim()
        ? `<div style="color:#4b5563;font-size:13px;line-height:1.4;margin-top:2px;">${escapeHtml(resource.description.trim())}</div>`
        : ''
      return `<li style="margin:0 0 10px;"><a href="${href}" style="color:#221672;font-weight:700;text-decoration:underline;">${title}</a>${description}</li>`
    })

  if (!items.length) return ''

  return [
    '<div style="margin:16px 0 0;">',
    '<p style="margin:0 0 8px;font-weight:700;color:#151233;">Resources from your practice</p>',
    `<ul style="margin:0;padding-left:18px;">${items.join('')}</ul>`,
    '</div>',
  ].join('')
}

export function renderResourcesEmailText(resources: ShareableResource[]) {
  const lines = resources
    .filter((resource) => resource.shareUrl.trim())
    .map((resource) => `- ${resource.title.trim() || 'Resource'}: ${resource.shareUrl}`)
  if (!lines.length) return ''
  return ['Resources from your practice', ...lines].join('\n')
}

export function parseListLines(body: string | null | undefined) {
  return (body ?? '')
    .split('\n')
    .map((line) => line.replace(/\s+$/, ''))
    .filter((line, index, lines) => line.trim() !== '' || (index > 0 && index < lines.length - 1))
}

export function listLineKind(line: string): 'check' | 'bullet' | 'text' {
  if (/^\s*[-*]\s+\[[ xX]\]\s+/.test(line) || /^\s*\[[ xX]\]\s+/.test(line)) return 'check'
  if (/^\s*[-*]\s+/.test(line)) return 'bullet'
  return 'text'
}

export function listLineText(line: string) {
  return line
    .replace(/^\s*[-*]\s+\[[ xX]\]\s+/, '')
    .replace(/^\s*\[[ xX]\]\s+/, '')
    .replace(/^\s*[-*]\s+/, '')
    .trim()
}

export function listLineChecked(line: string) {
  return /^\s*(?:[-*]\s+)?\[[xX]\]\s+/.test(line)
}

export function fictionalPracticeResources(): PracticeResource[] {
  return [
    {
      id: 'res-home-programme',
      tenant_id: 'tenant-harbour-kids',
      title: 'Home programme: pencil grasp',
      resource_type: 'file',
      description: 'Printable practice sheet for caregivers after OT sessions.',
      category: 'Occupational therapy',
      tags: ['home programme', 'fine motor'],
      body_text: null,
      body_html: null,
      body_json: null,
      source_url: null,
      storage_bucket: 'practice-resources',
      storage_path: 'tenant/tenant-harbour-kids/resources/res-home-programme/pencil-grasp.pdf',
      original_filename: 'pencil-grasp-home-programme.pdf',
      content_type: 'application/pdf',
      file_size_bytes: 248320,
      share_token: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      is_active: true,
      archived_at: null,
      created_by_profile_id: 'staff-leah',
      created_at: '2026-12-18T08:15:00.000Z',
      updated_at: '2026-12-18T08:15:00.000Z',
      created_by_name: 'Leah Mokoena',
    },
    {
      id: 'res-speech-video',
      tenant_id: 'tenant-harbour-kids',
      title: 'Tongue placement warm-up',
      resource_type: 'video',
      description: 'Short demonstration caregivers can replay before speech homework.',
      category: 'Speech therapy',
      tags: ['speech', 'homework'],
      body_text: null,
      body_html: null,
      body_json: null,
      source_url: 'https://www.youtube.com/watch?v=jNQXAC9IVRw',
      storage_bucket: null,
      storage_path: null,
      original_filename: null,
      content_type: null,
      file_size_bytes: null,
      share_token: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      is_active: true,
      archived_at: null,
      created_by_profile_id: 'staff-samira',
      created_at: '2026-12-20T10:40:00.000Z',
      updated_at: '2026-12-20T10:40:00.000Z',
      created_by_name: 'Samira Naidoo',
    },
    {
      id: 'res-school-link',
      tenant_id: 'tenant-harbour-kids',
      title: 'Classroom sensory strategies',
      resource_type: 'link',
      description: 'Plain-language guide teachers can use during busy school days.',
      category: 'School support',
      tags: ['school', 'sensory'],
      body_text: null,
      body_html: null,
      body_json: null,
      source_url: 'https://example.org/harbour-kids/classroom-sensory-strategies',
      storage_bucket: null,
      storage_path: null,
      original_filename: null,
      content_type: null,
      file_size_bytes: null,
      share_token: 'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc',
      is_active: true,
      archived_at: null,
      created_by_profile_id: 'staff-leah',
      created_at: '2026-12-21T13:05:00.000Z',
      updated_at: '2026-12-21T13:05:00.000Z',
      created_by_name: 'Leah Mokoena',
    },
    {
      id: 'res-morning-list',
      tenant_id: 'tenant-harbour-kids',
      title: 'Morning regulation checklist',
      resource_type: 'list',
      description: 'A short list families can tick off before leaving for school.',
      category: 'Daily routines',
      tags: ['checklist', 'regulation'],
      body_text: [
        'Morning regulation checklist',
        '- [ ] Drink water',
        '- [ ] 5 wall pushes',
        '- [ ] Pack sensory tool in school bag',
        '- [ ] Check visual timetable',
      ].join('\n'),
      body_html: null,
      body_json: null,
      source_url: null,
      storage_bucket: null,
      storage_path: null,
      original_filename: null,
      content_type: null,
      file_size_bytes: null,
      share_token: 'dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd',
      is_active: true,
      archived_at: null,
      created_by_profile_id: 'staff-reception',
      created_at: '2026-12-22T07:50:00.000Z',
      updated_at: '2026-12-22T07:50:00.000Z',
      created_by_name: 'Amina Patel',
    },
    {
      id: 'res-archived-pack',
      tenant_id: 'tenant-harbour-kids',
      title: 'Holiday activity pack 2025',
      resource_type: 'file',
      description: 'Archived pack kept for staff reference only.',
      category: 'Home programme',
      tags: ['holiday'],
      body_text: null,
      body_html: null,
      body_json: null,
      source_url: null,
      storage_bucket: 'practice-resources',
      storage_path: 'tenant/tenant-harbour-kids/resources/res-archived-pack/holiday-pack.pdf',
      original_filename: 'holiday-pack-2025.pdf',
      content_type: 'application/pdf',
      file_size_bytes: 512000,
      share_token: 'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee',
      is_active: false,
      archived_at: '2026-12-28T16:00:00.000Z',
      created_by_profile_id: 'staff-leah',
      created_at: '2026-11-30T09:00:00.000Z',
      updated_at: '2026-12-28T16:00:00.000Z',
      created_by_name: 'Leah Mokoena',
    },
    {
      id: 'res-morning-document',
      tenant_id: 'tenant-harbour-kids',
      title: 'Home programme: morning regulation',
      resource_type: 'document',
      description: 'A branded caregiver handout that can be shared or printed.',
      category: 'Home programme',
      tags: ['document', 'regulation', 'caregiver', 'school'],
      body_text: 'Home programme: morning regulation. Offer a drink of water. Do five wall pushes.',
      body_html: [
        '<h1>Home programme: morning regulation</h1>',
        '<p>This sheet is for caregivers supporting <strong>Ami Cole</strong> before school. Keep the steps short and predictable.</p>',
        '<h2>Before leaving home</h2>',
        '<ul><li>Offer a drink of water</li><li>Do <em>five wall pushes</em></li><li>Pack the labelled sensory tool</li></ul>',
        '<h2>If the morning feels rushed</h2>',
        '<ol><li>Pause at the front door</li><li>Name one feeling word</li><li>Use the visual timetable together</li></ol>',
        '<hr>',
        '<h2>Weekly practice log</h2>',
        '<table><thead><tr><th>Day</th><th>Completed</th><th>Notes</th></tr></thead><tbody>',
        '<tr><td>Monday</td><td>Yes</td><td>Used the visual timetable</td></tr>',
        '<tr><td>Tuesday</td><td>Partly</td><td>Needed a quieter start</td></tr>',
        '</tbody></table>',
        '<p>Questions? Read the practice guide at <a href="https://harbourkids.example/morning-regulation">harbourkids.example/morning-regulation</a>.</p>',
      ].join(''),
      body_json: null,
      source_url: null,
      storage_bucket: null,
      storage_path: null,
      original_filename: null,
      content_type: null,
      file_size_bytes: null,
      share_token: 'ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff',
      is_active: true,
      archived_at: null,
      created_by_profile_id: 'staff-leah',
      created_at: '2026-12-23T09:10:00.000Z',
      updated_at: '2026-12-23T09:10:00.000Z',
      created_by_name: 'Leah Mokoena',
    },
    {
      id: 'res-visual-timetable',
      tenant_id: 'tenant-harbour-kids',
      title: 'Visual timetable pictures',
      resource_type: 'file',
      description: 'Printable picture cards families can use for the after-school routine.',
      category: 'Daily routines',
      tags: ['visual supports', 'home programme', 'school'],
      body_text: null,
      body_html: null,
      body_json: null,
      source_url: null,
      storage_bucket: 'practice-resources',
      storage_path: 'tenant/tenant-harbour-kids/resources/res-visual-timetable/visual-timetable.pdf',
      original_filename: 'visual-timetable-cards.pdf',
      content_type: 'application/pdf',
      file_size_bytes: 186400,
      share_token: '1111111111111111111111111111111111111111111111111111111111111111',
      is_active: true,
      archived_at: null,
      created_by_profile_id: 'staff-samira',
      created_at: '2026-12-24T11:20:00.000Z',
      updated_at: '2026-12-26T09:05:00.000Z',
      created_by_name: 'Samira Naidoo',
    },
    {
      id: 'res-caregiver-guide',
      tenant_id: 'tenant-harbour-kids',
      title: 'Caregiver guide: busy waiting rooms',
      resource_type: 'document',
      description: 'A short branded note for families arriving early for appointments.',
      category: 'Practice information',
      tags: ['caregiver', 'waiting room'],
      body_text: 'Caregiver guide: busy waiting rooms. Arrive a few minutes early. Bring water and a familiar comfort item.',
      body_html: [
        '<h1>Caregiver guide: busy waiting rooms</h1>',
        '<p>If the waiting room feels busy, these steps can help the visit start more calmly.</p>',
        '<ul><li>Arrive a few minutes early</li><li>Bring water and a familiar comfort item</li><li>Ask reception if a quieter corner is free</li></ul>',
      ].join(''),
      body_json: null,
      source_url: null,
      storage_bucket: null,
      storage_path: null,
      original_filename: null,
      content_type: null,
      file_size_bytes: null,
      share_token: '2222222222222222222222222222222222222222222222222222222222222222',
      is_active: true,
      archived_at: null,
      created_by_profile_id: 'staff-reception',
      created_at: '2026-12-27T08:40:00.000Z',
      updated_at: '2026-12-29T14:15:00.000Z',
      created_by_name: 'Amina Patel',
    },
  ]
}

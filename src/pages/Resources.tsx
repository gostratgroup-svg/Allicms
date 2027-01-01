import { FormEvent, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { useAuthorization } from '../auth/permissions'
import { EmptyState, ErrorState, LoadingState } from '../components/UiState'
import { CloseButton } from '../components/CloseButton'
import { EyeIcon, LinkIcon, MoreIcon, PrintIcon } from '../components/icons'
import { Button, IconButton, SearchBar, StatusBadge } from '../components/ui'
import { useEscapeToClose } from '../lib/useEscapeToClose'
import { BrandedDocument } from '../components/resources/BrandedDocument'
import { DocumentEditor } from '../components/resources/DocumentEditor'
import { showErrorNotice, showSuccessNotice } from '../lib/appNotice'
import { documentPlainText, sanitizeDocumentHtml } from '../lib/documentHtml'
import {
  fictionalPracticeDocumentBranding,
  loadPracticeDocumentBranding,
  type PracticeDocumentBranding,
} from '../lib/practiceDocumentBranding'
import { formatFileSize } from '../lib/storageDocuments'
import {
  archivePracticeResource,
  createStaffResourceFileUrl,
  loadPracticeResources,
  restorePracticeResource,
  savePracticeResource,
  validateResourceDraft,
} from '../lib/resourcesClient'
import {
  CREATABLE_RESOURCE_TYPES,
  RESOURCE_FILE_ACCEPT,
  RESOURCE_TYPE_LABELS,
  documentDraftFromList,
  emptyResourceDraft,
  fictionalPracticeResources,
  filterResources,
  formatTags,
  getResourceShareUrl,
  isSafeHttpsUrl,
  listLineChecked,
  listLineKind,
  listLineText,
  parseListLines,
  parseTags,
  resourceFilterTypes,
  sortResources,
  videoThumbnailUrl,
  visibleResourceTags,
  type PracticeResource,
  type ResourceDraft,
  type ResourceSortDirection,
  type ResourceSortKey,
  type ResourceType,
} from '../lib/resources'
import { isSupabaseConfigured, supabase } from '../lib/supabase'

type StatusFilter = 'active' | 'archived' | 'all'

const RESOURCE_PAGE_SIZE = 20

function formatResourceDate(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric' })
}

function resourceSummary(resource: PracticeResource) {
  return resource.description
    || resource.original_filename
    || resource.source_url
    || (resource.resource_type === 'document' ? documentPlainText(resource.body_html).slice(0, 90) : '')
    || (resource.resource_type === 'list' ? (resource.body_text ?? '').split('\n').find((line) => line.trim()) : '')
    || 'No description'
}

function draftFromResource(resource: PracticeResource | null): ResourceDraft {
  if (!resource) return { ...emptyResourceDraft, resource_type: 'document' }
  return {
    title: resource.title,
    resource_type: resource.resource_type,
    description: resource.description ?? '',
    category: resource.category ?? '',
    tags: formatTags(resource.tags),
    body_text: resource.body_text ?? '',
    body_html: resource.body_html ?? '',
    body_json: resource.body_json ?? null,
    source_url: resource.source_url ?? '',
  }
}

function ResourceTypeMark({ type }: { type: ResourceType }) {
  return (
    <span className={`resource-type-chip resource-type-${type}`}>
      <ResourceTypeIcon type={type} />
      {RESOURCE_TYPE_LABELS[type]}
    </span>
  )
}

function ResourceTypeIcon({ type }: { type: ResourceType }) {
  const common = {
    width: 14,
    height: 14,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.9,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  }

  if (type === 'document') {
    return (
      <svg {...common}>
        <path d="M7 4.5h7.2L19 9.2V19a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 6 19V6A1.5 1.5 0 0 1 7.5 4.5Z" />
        <path d="M14 4.8V9h4.4" />
        <path d="M9 13h6M9 16.2h4.2" />
      </svg>
    )
  }
  if (type === 'file') {
    return (
      <svg {...common}>
        <path d="M8 4.5h6.2L18.5 9v10A1.5 1.5 0 0 1 17 20.5H8A1.5 1.5 0 0 1 6.5 19V6A1.5 1.5 0 0 1 8 4.5Z" />
        <path d="M14 4.8V9h4.3" />
      </svg>
    )
  }
  if (type === 'link') {
    return <LinkIcon size={14} />
  }
  if (type === 'video') {
    return (
      <svg {...common}>
        <rect x="4" y="6.5" width="16" height="11" rx="2" />
        <path d="m10.2 9.6 5 2.4-5 2.4Z" />
      </svg>
    )
  }
  return (
    <svg {...common}>
      <path d="M8 7h11M8 12h11M8 17h11" />
      <path d="M5 7h.01M5 12h.01M5 17h.01" />
    </svg>
  )
}

function ResourceModal({
  title,
  eyebrow,
  onClose,
  children,
}: {
  title: string
  eyebrow: string
  onClose: () => void
  children: ReactNode
}) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.currentTarget === event.target) onClose()
    }}>
      <section className="modal-window resource-modal" role="dialog" aria-modal="true" aria-labelledby="resource-modal-title">
        <header className="modal-header">
          <div>
            <p>{eyebrow}</p>
            <h2 id="resource-modal-title">{title}</h2>
          </div>
          <CloseButton onClick={onClose} />
        </header>
        {children}
      </section>
    </div>
  )
}

function ListPreview({ body }: { body: string | null }) {
  return (
    <div className="resource-list-preview">
      {parseListLines(body).map((line, index) => {
        const kind = listLineKind(line)
        if (kind === 'check') {
          return (
            <label key={`${line}-${index}`}>
              <input type="checkbox" checked={listLineChecked(line)} readOnly />
              <span>{listLineText(line)}</span>
            </label>
          )
        }
        if (kind === 'bullet') return <p key={`${line}-${index}`}>• {listLineText(line)}</p>
        return <p key={`${line}-${index}`}>{line}</p>
      })}
    </div>
  )
}

function ResourceOverflowMenu({
  resource,
  canManage,
  onEdit,
  onArchive,
  onRestore,
  onConvert,
}: {
  resource: PracticeResource
  canManage: boolean
  onEdit: () => void
  onArchive: () => void
  onRestore: () => void
  onConvert: () => void
}) {
  const [open, setOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  if (!canManage) return null

  return (
    <div className="resource-overflow" ref={menuRef}>
      <IconButton
        label={`More actions for ${resource.title}`}
        title="More actions"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((current) => !current)}
      >
        <MoreIcon />
      </IconButton>
      {open && (
        <div className="resource-overflow-menu" role="menu">
          {resource.is_active && (
            <button type="button" role="menuitem" onClick={() => { setOpen(false); onEdit() }}>Edit</button>
          )}
          {resource.resource_type === 'list' && resource.is_active && (
            <button type="button" role="menuitem" onClick={() => { setOpen(false); onConvert() }}>Convert to Document</button>
          )}
          {resource.is_active ? (
            <button type="button" role="menuitem" onClick={() => { setOpen(false); onArchive() }}>Archive</button>
          ) : (
            <button type="button" role="menuitem" onClick={() => { setOpen(false); onRestore() }}>Restore</button>
          )}
        </div>
      )}
    </div>
  )
}

export function ResourcesPage() {
  const { activeTenant, profile } = useAuth()
  const authorization = useAuthorization()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const fixtureMode = import.meta.env.DEV && (
    searchParams.get('fixture') === '1'
    || searchParams.get('preview') === '1'
    || location.pathname === '/resources-preview'
  )
  const canManage = authorization.hasRole('admin', 'therapist', 'receptionist') || fixtureMode
  const [resources, setResources] = useState<PracticeResource[]>([])
  const [query, setQuery] = useState('')
  const [typeFilter, setTypeFilter] = useState<ResourceType | 'all'>('all')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('active')
  const [sortKey, setSortKey] = useState<ResourceSortKey>('updated')
  const [sortDirection, setSortDirection] = useState<ResourceSortDirection>('desc')
  const [visibleCount, setVisibleCount] = useState(RESOURCE_PAGE_SIZE)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [editorOpen, setEditorOpen] = useState(false)
  const [editing, setEditing] = useState<PracticeResource | null>(null)
  const [draft, setDraft] = useState<ResourceDraft>(draftFromResource(null))
  const [file, setFile] = useState<File | null>(null)
  const [saving, setSaving] = useState(false)
  const [preview, setPreview] = useState<PracticeResource | null>(null)
  const [previewUrl, setPreviewUrl] = useState('')
  const [branding, setBranding] = useState<PracticeDocumentBranding>(fictionalPracticeDocumentBranding())

  const loadResources = useCallback(async () => {
    setLoading(true)
    setLoadError('')

    if (fixtureMode) {
      setResources(fictionalPracticeResources())
      setBranding(fictionalPracticeDocumentBranding())
      setLoading(false)
      return
    }

    if (!activeTenant?.id) {
      setLoadError('Select a practice workspace to open resources.')
      setLoading(false)
      return
    }

    if (!supabase || !isSupabaseConfigured) {
      setLoadError('Supabase is not configured for this environment.')
      setLoading(false)
      return
    }

    try {
      const [rows, nextBranding] = await Promise.all([
        loadPracticeResources(supabase, activeTenant.id),
        loadPracticeDocumentBranding(supabase, activeTenant.id, activeTenant.practice_name),
      ])
      setResources(rows)
      setBranding(nextBranding)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Resources could not be loaded.'
      setLoadError(/practice_resources|schema cache|does not exist/i.test(message)
        ? 'The resources library is not available yet. Apply the practice resources migration, then refresh.'
        : message)
      setResources([])
    } finally {
      setLoading(false)
    }
  }, [activeTenant?.id, activeTenant?.practice_name, fixtureMode])

  useEffect(() => {
    void loadResources()
  }, [loadResources])

  const typeOptions = useMemo(() => resourceFilterTypes(resources), [resources])

  useEffect(() => {
    if (typeFilter !== 'all' && !typeOptions.includes(typeFilter)) setTypeFilter('all')
  }, [typeFilter, typeOptions])

  const visibleResources = useMemo(
    () => sortResources(
      filterResources(resources, { query, type: typeFilter, status: statusFilter }),
      sortKey,
      sortDirection,
    ),
    [query, resources, sortDirection, sortKey, statusFilter, typeFilter],
  )

  useEffect(() => {
    setVisibleCount(RESOURCE_PAGE_SIZE)
  }, [query, sortDirection, sortKey, statusFilter, typeFilter])

  const pagedResources = visibleResources.slice(0, visibleCount)
  const hasActiveFilters = Boolean(query.trim()) || typeFilter !== 'all' || statusFilter !== 'active'

  const toggleSort = (key: ResourceSortKey) => {
    if (sortKey === key) {
      setSortDirection((current) => current === 'asc' ? 'desc' : 'asc')
      return
    }
    setSortKey(key)
    setSortDirection(key === 'title' ? 'asc' : 'desc')
  }

  const openCreate = () => {
    setEditing(null)
    setDraft(draftFromResource(null))
    setFile(null)
    setEditorOpen(true)
  }

  const openEdit = (resource: PracticeResource) => {
    setEditing(resource)
    setDraft(draftFromResource(resource))
    setFile(null)
    setEditorOpen(true)
  }

  const closeEditor = () => {
    if (saving) return
    setEditorOpen(false)
  }

  useEscapeToClose(closeEditor, editorOpen && draft.resource_type === 'document' && !saving)
  useEscapeToClose(() => setPreview(null), Boolean(preview && preview.resource_type === 'document'))

  const persistDraft = async (nextDraft: ResourceDraft, nextFile: File | null, editingResource: PracticeResource | null) => {
    const validationError = validateResourceDraft(nextDraft, nextFile, Boolean(editingResource))
    if (validationError) {
      showErrorNotice(validationError)
      return null
    }

    if (fixtureMode) {
      const nextResource: PracticeResource = {
        id: editingResource?.id ?? `res-${Date.now()}`,
        tenant_id: 'tenant-harbour-kids',
        title: nextDraft.title.trim(),
        resource_type: nextDraft.resource_type,
        description: nextDraft.description.trim() || null,
        category: nextDraft.category.trim() || null,
        tags: parseTags(nextDraft.tags),
        body_text: nextDraft.resource_type === 'list'
          ? nextDraft.body_text.trim()
          : nextDraft.resource_type === 'document'
            ? documentPlainText(nextDraft.body_html)
            : null,
        body_html: nextDraft.resource_type === 'document' ? sanitizeDocumentHtml(nextDraft.body_html) : null,
        body_json: nextDraft.resource_type === 'document' ? nextDraft.body_json : null,
        source_url: nextDraft.resource_type === 'link' || nextDraft.resource_type === 'video' ? nextDraft.source_url.trim() : null,
        storage_bucket: nextDraft.resource_type === 'file' ? 'practice-resources' : null,
        storage_path: nextDraft.resource_type === 'file' ? `tenant/tenant-harbour-kids/resources/${editingResource?.id ?? 'new'}/file` : null,
        original_filename: nextFile?.name ?? editingResource?.original_filename ?? null,
        content_type: nextFile?.type ?? editingResource?.content_type ?? null,
        file_size_bytes: nextFile?.size ?? editingResource?.file_size_bytes ?? null,
        share_token: editingResource?.share_token ?? 'ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff',
        is_active: editingResource?.is_active ?? true,
        archived_at: editingResource?.archived_at ?? null,
        created_by_profile_id: 'staff-preview',
        created_at: editingResource?.created_at ?? new Date().toISOString(),
        updated_at: new Date().toISOString(),
        created_by_name: editingResource?.created_by_name ?? 'Leah Mokoena',
      }
      setResources((current) => editingResource
        ? current.map((resource) => resource.id === editingResource.id ? nextResource : resource)
        : [nextResource, ...current])
      return nextResource
    }

    if (!supabase || !activeTenant?.id || !profile?.id) return null
    setSaving(true)
    try {
      const saved = await savePracticeResource(supabase, {
        tenantId: activeTenant.id,
        resource: editingResource,
        draft: nextDraft,
        file: nextFile,
        profileId: profile.id,
      })
      await loadResources()
      return saved
    } catch (error) {
      showErrorNotice(error instanceof Error ? error.message : 'The resource could not be saved.')
      return null
    } finally {
      setSaving(false)
    }
  }

  const saveResource = async (event: FormEvent) => {
    event.preventDefault()
    const saved = await persistDraft(draft, file, editing)
    if (!saved) return
    setEditorOpen(false)
    showSuccessNotice(editing ? 'Resource updated.' : 'Resource added.')
  }

  const convertListToDocument = async (resource: PracticeResource) => {
    if (resource.resource_type !== 'list') return
    const nextDraft = documentDraftFromList(resource)
    const saved = await persistDraft(nextDraft, null, null)
    if (!saved) return
    showSuccessNotice('Document created from this list. The original list was kept.')
  }

  const archiveResource = async (resource: PracticeResource) => {
    if (fixtureMode) {
      setResources((current) => current.map((item) => item.id === resource.id
        ? { ...item, is_active: false, archived_at: new Date().toISOString() }
        : item))
      showSuccessNotice('Resource archived.')
      return
    }
    if (!supabase) return
    try {
      await archivePracticeResource(supabase, resource.id)
      await loadResources()
      showSuccessNotice('Resource archived.')
    } catch (error) {
      showErrorNotice(error instanceof Error ? error.message : 'The resource could not be archived.')
    }
  }

  const restoreResource = async (resource: PracticeResource) => {
    if (fixtureMode) {
      setResources((current) => current.map((item) => item.id === resource.id
        ? { ...item, is_active: true, archived_at: null }
        : item))
      showSuccessNotice('Resource restored.')
      return
    }
    if (!supabase || !activeTenant?.id || !profile?.id) return
    try {
      await restorePracticeResource(supabase, resource.id, activeTenant.id, profile.id)
      await loadResources()
      showSuccessNotice('Resource restored.')
    } catch (error) {
      showErrorNotice(error instanceof Error ? error.message : 'The resource could not be restored.')
    }
  }

  const openPreview = async (resource: PracticeResource) => {
    setPreview(resource)
    setPreviewUrl('')
    if (resource.resource_type === 'file' && !fixtureMode && supabase) {
      try {
        setPreviewUrl(await createStaffResourceFileUrl(supabase, resource))
      } catch (error) {
        showErrorNotice(error instanceof Error ? error.message : 'The file could not be opened.')
      }
    }
    if (resource.resource_type === 'link' || resource.resource_type === 'video') {
      setPreviewUrl(resource.source_url ?? '')
    }
  }

  const printDocument = async (resource: PracticeResource) => {
    await openPreview(resource)
    window.setTimeout(() => window.print(), 50)
  }

  const copyShareLink = async (resource: PracticeResource) => {
    const shareUrl = getResourceShareUrl(resource)
    try {
      await navigator.clipboard.writeText(shareUrl)
      showSuccessNotice('Share link copied.')
    } catch {
      showErrorNotice('The share link could not be copied.')
    }
  }

  if (loading) {
    return <LoadingState title="Loading resources" description="Preparing files, links, videos, lists and documents for this practice." />
  }

  if (loadError) {
    return (
      <ErrorState
        title="Resources unavailable"
        description={loadError}
        actions={<Button variant="secondary" onClick={() => void loadResources()}>Try again</Button>}
      />
    )
  }

  const typeSelect = (disabled: boolean) => (
    <select
      value={draft.resource_type}
      disabled={disabled}
      onChange={(event) => setDraft((current) => ({ ...current, resource_type: event.target.value as ResourceType }))}
    >
      {CREATABLE_RESOURCE_TYPES.map((type) => (
        <option value={type} key={type}>{RESOURCE_TYPE_LABELS[type]}</option>
      ))}
    </select>
  )

  return (
    <div className="resources-page">
      {fixtureMode && (
        <p className="resources-fixture-banner">Preview uses fictional Harbour Kids Therapy resources only.</p>
      )}

      <div className="resource-toolbar">
        <SearchBar
          label="Search resources"
          value={query}
          placeholder="Search title, tag, category or file name"
          onChange={setQuery}
        />
        <label className="resource-filter">
          <span>Type</span>
          <select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value as ResourceType | 'all')}>
            <option value="all">All types</option>
            {typeOptions.map((type) => (
              <option value={type} key={type}>{RESOURCE_TYPE_LABELS[type]}</option>
            ))}
          </select>
        </label>
        <label className="resource-filter">
          <span>Status</span>
          <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}>
            <option value="active">Active</option>
            <option value="archived">Archived</option>
            <option value="all">All</option>
          </select>
        </label>
        <div className="resource-toolbar-actions">
          {canManage && <Button onClick={openCreate}>Add resource</Button>}
        </div>
      </div>

      {visibleResources.length === 0 ? (
        <EmptyState
          title={resources.length === 0 ? 'No resources yet' : 'No matching resources'}
          description={resources.length === 0
            ? 'Add files, links, videos or documents that staff can share with patients.'
            : hasActiveFilters
              ? 'Try another search, or clear the type and status filters.'
              : 'Add files, links, videos or documents that staff can share with patients.'}
          actions={canManage && resources.length === 0 ? <Button onClick={openCreate}>Add resource</Button> : undefined}
        />
      ) : (
        <div className="resource-table" role="table" aria-label="Practice resources">
          <div className="resource-table-head" role="row">
            <span role="columnheader">Type</span>
            <span role="columnheader" aria-sort={sortKey === 'title' ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none'}>
              <button type="button" className="resource-sort-button" onClick={() => toggleSort('title')}>
                Title{sortKey === 'title' ? (sortDirection === 'asc' ? ' ↑' : ' ↓') : ''}
              </button>
            </span>
            <span role="columnheader">Category</span>
            <span role="columnheader">Tags</span>
            <span role="columnheader">Status</span>
            <span role="columnheader">Added by</span>
            <span role="columnheader" aria-sort={sortKey === 'updated' ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none'}>
              <button type="button" className="resource-sort-button" onClick={() => toggleSort('updated')}>
                Updated{sortKey === 'updated' ? (sortDirection === 'asc' ? ' ↑' : ' ↓') : ''}
              </button>
            </span>
            <span role="columnheader">Actions</span>
          </div>
          {pagedResources.map((resource) => {
            const tags = visibleResourceTags(resource.tags)
            return (
              <div className="resource-table-row" role="row" key={resource.id}>
                <div className="resource-table-type" role="cell">
                  <ResourceTypeMark type={resource.resource_type} />
                </div>
                <div className="resource-table-title" role="cell">
                  <button type="button" className="resource-title-button" onClick={() => void openPreview(resource)}>
                    <strong>{resource.title}</strong>
                    <small>{resourceSummary(resource)}</small>
                  </button>
                </div>
                <div className="resource-table-category" role="cell">{resource.category || '—'}</div>
                <div className="resource-table-tags" role="cell">
                  {tags.shown.length ? tags.shown.map((tag) => (
                    <span className="resource-tag-chip" key={tag}>{tag}</span>
                  )) : <span className="resource-table-muted">—</span>}
                  {tags.extra > 0 && (
                    <span className="resource-tag-chip is-more" aria-label={`${tags.extra} more tags`}>
                      +{tags.extra}
                    </span>
                  )}
                </div>
                <div className="resource-table-status" role="cell">
                  <StatusBadge tone={resource.is_active ? 'success' : 'neutral'}>
                    {resource.is_active ? 'Active' : 'Archived'}
                  </StatusBadge>
                </div>
                <div className="resource-table-author" role="cell">{resource.created_by_name || 'Practice staff'}</div>
                <div className="resource-table-updated" role="cell">{formatResourceDate(resource.updated_at)}</div>
                <div className="resource-table-actions" role="cell">
                  <IconButton label={`Preview ${resource.title}`} title="Preview" onClick={() => void openPreview(resource)}>
                    <EyeIcon size={16} />
                  </IconButton>
                  {resource.resource_type === 'document' && (
                    <IconButton label={`Print ${resource.title}`} title="Print" onClick={() => void printDocument(resource)}>
                      <PrintIcon />
                    </IconButton>
                  )}
                  <IconButton label={`Copy link for ${resource.title}`} title="Copy link" onClick={() => void copyShareLink(resource)}>
                    <LinkIcon />
                  </IconButton>
                  <ResourceOverflowMenu
                    resource={resource}
                    canManage={canManage}
                    onEdit={() => openEdit(resource)}
                    onArchive={() => void archiveResource(resource)}
                    onRestore={() => void restoreResource(resource)}
                    onConvert={() => void convertListToDocument(resource)}
                  />
                </div>
              </div>
            )
          })}
          {visibleResources.length > pagedResources.length && (
            <div className="resource-table-more">
              <Button variant="secondary" onClick={() => setVisibleCount((current) => current + RESOURCE_PAGE_SIZE)}>
                Show more resources
              </Button>
            </div>
          )}
        </div>
      )}

      {editorOpen && draft.resource_type === 'document' && (
        <div className="document-editor-overlay" role="dialog" aria-modal="true" aria-labelledby="document-editor-title">
          <form className="document-editor-page" onSubmit={(event) => void saveResource(event)}>
            <header className="document-editor-header">
              <div>
                <p>Resources</p>
                <h2 id="document-editor-title">{editing ? 'Edit document' : 'New document'}</h2>
              </div>
              <div className="resource-form-actions">
                <Button variant="secondary" onClick={closeEditor} disabled={saving}>Cancel</Button>
                <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save document'}</Button>
              </div>
            </header>
            <div className="document-editor-fields">
              <label>
                <span>Title</span>
                <input value={draft.title} onChange={(event) => setDraft((current) => ({ ...current, title: event.target.value }))} required />
              </label>
              <label>
                <span>Type</span>
                {typeSelect(Boolean(editing))}
              </label>
              <label className="wide-field">
                <span>Short description</span>
                <input value={draft.description} onChange={(event) => setDraft((current) => ({ ...current, description: event.target.value }))} />
              </label>
              <label>
                <span>Category</span>
                <input value={draft.category} onChange={(event) => setDraft((current) => ({ ...current, category: event.target.value }))} />
              </label>
              <label>
                <span>Tags</span>
                <input value={draft.tags} placeholder="home programme, school" onChange={(event) => setDraft((current) => ({ ...current, tags: event.target.value }))} />
              </label>
            </div>
            <DocumentEditor
              value={draft.body_html}
              jsonValue={draft.body_json}
              disabled={saving}
              onChange={(html, json) => setDraft((current) => ({ ...current, body_html: html, body_json: json }))}
            />
          </form>
        </div>
      )}

      {editorOpen && draft.resource_type !== 'document' && (
        <ResourceModal
          eyebrow="Resources"
          title={editing ? 'Edit resource' : 'Add resource'}
          onClose={closeEditor}
        >
            <form className="resource-form" onSubmit={(event) => void saveResource(event)}>
              <label>
                <span>Title</span>
                <input value={draft.title} onChange={(event) => setDraft((current) => ({ ...current, title: event.target.value }))} required />
              </label>
              <label>
                <span>Type</span>
                {draft.resource_type === 'list' ? (
                  <>
                    <input value="List (legacy)" readOnly aria-readonly="true" />
                    <small className="resource-legacy-hint">Lists are now written as Documents. Convert this list to keep a printable copy, or continue editing the original.</small>
                  </>
                ) : typeSelect(Boolean(editing))}
              </label>
              <label className="wide-field">
                <span>Short description</span>
                <input value={draft.description} onChange={(event) => setDraft((current) => ({ ...current, description: event.target.value }))} />
              </label>
              <label>
                <span>Category</span>
                <input value={draft.category} onChange={(event) => setDraft((current) => ({ ...current, category: event.target.value }))} />
              </label>
              <label>
                <span>Tags</span>
                <input value={draft.tags} placeholder="home programme, school" onChange={(event) => setDraft((current) => ({ ...current, tags: event.target.value }))} />
              </label>
              {draft.resource_type === 'file' && !editing && (
                <label className="wide-field">
                  <span>File</span>
                  <input type="file" accept={RESOURCE_FILE_ACCEPT} onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
                </label>
              )}
              {(draft.resource_type === 'link' || draft.resource_type === 'video') && (
                <label className="wide-field">
                  <span>{draft.resource_type === 'video' ? 'Video URL' : 'Link URL'}</span>
                  <input value={draft.source_url} placeholder="https://" onChange={(event) => setDraft((current) => ({ ...current, source_url: event.target.value }))} />
                </label>
              )}
              {draft.resource_type === 'list' && (
                <label className="wide-field">
                  <span>List or notes</span>
                  <textarea
                    rows={8}
                    value={draft.body_text}
                    placeholder={'Morning checklist\n- [ ] Drink water\n- [ ] Pack school bag'}
                    onChange={(event) => setDraft((current) => ({ ...current, body_text: event.target.value }))}
                  />
                </label>
              )}
              <div className="resource-form-actions">
                {draft.resource_type === 'list' && editing && (
                  <Button variant="secondary" onClick={() => void convertListToDocument(editing)} disabled={saving}>
                    Convert to Document
                  </Button>
                )}
                <Button variant="secondary" onClick={closeEditor} disabled={saving}>Cancel</Button>
                <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save resource'}</Button>
              </div>
            </form>
        </ResourceModal>
      )}

      {preview && preview.resource_type === 'document' && (
        <div className="document-preview-overlay" role="dialog" aria-modal="true" aria-labelledby="document-preview-title">
          <div className="document-preview-toolbar no-print">
            <div>
              <p>Staff preview</p>
              <h2 id="document-preview-title">{preview.title}</h2>
            </div>
            <div className="resource-form-actions">
              <CloseButton label="Close document preview" onClick={() => setPreview(null)} />
              <Button variant="secondary" onClick={() => void copyShareLink(preview)}>Copy share link</Button>
              <Button onClick={() => window.print()}>Print</Button>
            </div>
          </div>
          <BrandedDocument
            title={preview.title}
            html={preview.body_html ?? ''}
            description={preview.description}
            branding={branding}
            showActions={false}
          />
        </div>
      )}

      {preview && preview.resource_type !== 'document' && (
        <ResourceModal
          eyebrow={RESOURCE_TYPE_LABELS[preview.resource_type]}
          title={preview.title}
          onClose={() => setPreview(null)}
        >
            <div className="resource-preview">
              {preview.description && <p>{preview.description}</p>}
              {preview.resource_type === 'list' && <ListPreview body={preview.body_text} />}
              {preview.resource_type === 'video' && videoThumbnailUrl(preview.source_url) && (
                <img src={videoThumbnailUrl(preview.source_url)} alt="" className="resource-preview-thumb" />
              )}
              {preview.resource_type === 'file' && (
                <p>{preview.original_filename} · {formatFileSize(preview.file_size_bytes)}</p>
              )}
              <p className="resource-share-url">{getResourceShareUrl(preview)}</p>
              <div className="resource-form-actions">
                {previewUrl && isSafeHttpsUrl(previewUrl) && (
                  <Button onClick={() => window.open(previewUrl, '_blank', 'noopener,noreferrer')}>Open</Button>
                )}
                {preview.resource_type === 'file' && fixtureMode && (
                  <Button variant="secondary" disabled>File preview needs storage</Button>
                )}
                <Button variant="secondary" onClick={() => void copyShareLink(preview)}>Copy share link</Button>
              </div>
            </div>
        </ResourceModal>
      )}
    </div>
  )
}

export function ResourcesPreviewPage() {
  return (
    <div className="resources-preview-shell">
      <header>
        <p>Harbour Kids Therapy</p>
        <h1>Resources</h1>
      </header>
      <ResourcesPage />
    </div>
  )
}

import { FormEvent, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { useAuthorization } from '../auth/permissions'
import { EmptyState, ErrorState, LoadingState } from '../components/UiState'
import { CloseButton } from '../components/CloseButton'
import { Button, Card, SearchBar, StatusBadge } from '../components/ui'
import { useEscapeToClose } from '../lib/useEscapeToClose'
import { BrandedDocument } from '../components/resources/BrandedDocument'
import { DocumentEditor } from '../components/resources/DocumentEditor'
import { ResourcePicker } from '../components/resources/ResourcePicker'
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
  RESOURCE_FILE_ACCEPT,
  RESOURCE_TYPE_LABELS,
  RESOURCE_TYPES,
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
  renderResourcesEmailHtml,
  videoThumbnailUrl,
  type PracticeResource,
  type ResourceDraft,
  type ResourceType,
  type ShareableResource,
} from '../lib/resources'
import { isSupabaseConfigured, supabase } from '../lib/supabase'

type StatusFilter = 'active' | 'archived' | 'all'

function formatCreatedAt(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric' })
}

function draftFromResource(resource: PracticeResource | null): ResourceDraft {
  if (!resource) return emptyResourceDraft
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
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [editorOpen, setEditorOpen] = useState(false)
  const [editing, setEditing] = useState<PracticeResource | null>(null)
  const [draft, setDraft] = useState<ResourceDraft>(emptyResourceDraft)
  const [file, setFile] = useState<File | null>(null)
  const [saving, setSaving] = useState(false)
  const [preview, setPreview] = useState<PracticeResource | null>(null)
  const [previewUrl, setPreviewUrl] = useState('')
  const [pickerOpen, setPickerOpen] = useState(false)
  const [picked, setPicked] = useState<ShareableResource[]>([])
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

  const visibleResources = useMemo(
    () => filterResources(resources, { query, type: typeFilter, status: statusFilter }),
    [query, resources, statusFilter, typeFilter],
  )

  const openCreate = () => {
    setEditing(null)
    setDraft(emptyResourceDraft)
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

  const saveResource = async (event: FormEvent) => {
    event.preventDefault()
    const validationError = validateResourceDraft(draft, file, Boolean(editing))
    if (validationError) {
      showErrorNotice(validationError)
      return
    }

    if (fixtureMode) {
      const nextResource: PracticeResource = {
        id: editing?.id ?? `res-${Date.now()}`,
        tenant_id: 'tenant-harbour-kids',
        title: draft.title.trim(),
        resource_type: draft.resource_type,
        description: draft.description.trim() || null,
        category: draft.category.trim() || null,
        tags: parseTags(draft.tags),
        body_text: draft.resource_type === 'list'
          ? draft.body_text.trim()
          : draft.resource_type === 'document'
            ? documentPlainText(draft.body_html)
            : null,
        body_html: draft.resource_type === 'document' ? sanitizeDocumentHtml(draft.body_html) : null,
        body_json: draft.resource_type === 'document' ? draft.body_json : null,
        source_url: draft.resource_type === 'link' || draft.resource_type === 'video' ? draft.source_url.trim() : null,
        storage_bucket: draft.resource_type === 'file' ? 'practice-resources' : null,
        storage_path: draft.resource_type === 'file' ? `tenant/tenant-harbour-kids/resources/${editing?.id ?? 'new'}/file` : null,
        original_filename: file?.name ?? editing?.original_filename ?? null,
        content_type: file?.type ?? editing?.content_type ?? null,
        file_size_bytes: file?.size ?? editing?.file_size_bytes ?? null,
        share_token: editing?.share_token ?? 'ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff',
        is_active: editing?.is_active ?? true,
        archived_at: editing?.archived_at ?? null,
        created_by_profile_id: 'staff-preview',
        created_at: editing?.created_at ?? new Date().toISOString(),
        updated_at: new Date().toISOString(),
        created_by_name: editing?.created_by_name ?? 'Leah Mokoena',
      }
      setResources((current) => editing
        ? current.map((resource) => resource.id === editing.id ? nextResource : resource)
        : [nextResource, ...current])
      setEditorOpen(false)
      showSuccessNotice(editing ? 'Resource updated.' : 'Resource added.')
      return
    }

    if (!supabase || !activeTenant?.id || !profile?.id) return
    setSaving(true)
    try {
      await savePracticeResource(supabase, {
        tenantId: activeTenant.id,
        resource: editing,
        draft,
        file,
        profileId: profile.id,
      })
      await loadResources()
      setEditorOpen(false)
      showSuccessNotice(editing ? 'Resource updated.' : 'Resource added.')
    } catch (error) {
      showErrorNotice(error instanceof Error ? error.message : 'The resource could not be saved.')
    } finally {
      setSaving(false)
    }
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
            {RESOURCE_TYPES.map((type) => (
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
          <Button variant="secondary" onClick={() => setPickerOpen(true)}>Preview picker</Button>
          {canManage && <Button onClick={openCreate}>Add resource</Button>}
        </div>
      </div>

      {visibleResources.length === 0 ? (
        <EmptyState
          title="No resources yet"
          description="Add files, links, videos, checklists or documents that staff can share with patients."
          actions={canManage ? <Button onClick={openCreate}>Add resource</Button> : undefined}
        />
      ) : (
        <div className="resource-grid">
          {visibleResources.map((resource) => {
            const thumbnail = resource.resource_type === 'video' ? videoThumbnailUrl(resource.source_url) : ''
            return (
              <Card className="resource-card" key={resource.id}>
                <button type="button" className="resource-card-main" onClick={() => void openPreview(resource)}>
                  {thumbnail ? (
                    <img src={thumbnail} alt="" className="resource-thumb" />
                  ) : (
                    <span className={`resource-type-mark resource-type-${resource.resource_type}`}>
                      {RESOURCE_TYPE_LABELS[resource.resource_type]}
                    </span>
                  )}
                  <span className="resource-card-copy">
                    <strong>{resource.title}</strong>
                    <small>{resource.description || resource.original_filename || resource.source_url || (resource.resource_type === 'document' ? documentPlainText(resource.body_html).slice(0, 90) : '') || 'No description'}</small>
                    <span className="resource-meta">
                      <StatusBadge tone={resource.is_active ? 'success' : 'neutral'}>
                        {resource.is_active ? 'Active' : 'Archived'}
                      </StatusBadge>
                      {resource.category && <em>{resource.category}</em>}
                      <em>{resource.created_by_name || 'Practice staff'}</em>
                      <em>{formatCreatedAt(resource.created_at)}</em>
                    </span>
                  </span>
                </button>
                <div className="resource-card-actions">
                  <Button variant="ghost" onClick={() => void openPreview(resource)}>{resource.resource_type === 'document' ? 'Preview' : 'Open'}</Button>
                  {resource.resource_type === 'document' && (
                    <Button variant="ghost" onClick={() => {
                      void openPreview(resource).then(() => window.setTimeout(() => window.print(), 50))
                    }}>Print</Button>
                  )}
                  <Button variant="ghost" onClick={() => void copyShareLink(resource)}>Copy link</Button>
                  {canManage && resource.is_active && <Button variant="ghost" onClick={() => openEdit(resource)}>Edit</Button>}
                  {canManage && resource.is_active && <Button variant="ghost" onClick={() => void archiveResource(resource)}>Archive</Button>}
                  {canManage && !resource.is_active && <Button variant="ghost" onClick={() => void restoreResource(resource)}>Restore</Button>}
                </div>
              </Card>
            )
          })}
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
                <select
                  value={draft.resource_type}
                  disabled={Boolean(editing)}
                  onChange={(event) => setDraft((current) => ({ ...current, resource_type: event.target.value as ResourceType }))}
                >
                  {RESOURCE_TYPES.map((type) => (
                    <option value={type} key={type}>{RESOURCE_TYPE_LABELS[type]}</option>
                  ))}
                </select>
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
                <select
                  value={draft.resource_type}
                  disabled={Boolean(editing)}
                  onChange={(event) => setDraft((current) => ({ ...current, resource_type: event.target.value as ResourceType }))}
                >
                  {RESOURCE_TYPES.map((type) => (
                    <option value={type} key={type}>{RESOURCE_TYPE_LABELS[type]}</option>
                  ))}
                </select>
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

      {pickerOpen && (
        <ResourceModal
          eyebrow="Feedback & Communication"
          title="Attach resources"
          onClose={() => setPickerOpen(false)}
        >
            <ResourcePicker fixtureMode={fixtureMode} onChange={setPicked} />
            {picked.length > 0 && (
              <div className="resource-email-preview">
                <strong>Email-safe links</strong>
                <div dangerouslySetInnerHTML={{ __html: renderResourcesEmailHtml(picked) }} />
              </div>
            )}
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

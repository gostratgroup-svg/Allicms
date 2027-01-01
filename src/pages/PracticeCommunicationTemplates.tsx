import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '../auth/AuthContext'
import { useAuthorization } from '../auth/permissions'
import { EditableField } from '../components/EditableField'
import { EditSaveControls } from '../components/EditSaveControls'
import { EmptyState, ErrorState, LoadingState } from '../components/UiState'
import { Button, Card, StatusBadge } from '../components/ui'
import { showErrorNotice, showSuccessNotice } from '../lib/appNotice'
import { isSupabaseConfigured, supabase } from '../lib/supabase'
import type { Database } from '../lib/database.types'

type EmailSettingsRow = Database['public']['Tables']['practice_email_settings']['Row']

type CommunicationTemplateRow = Database['public']['Tables']['communication_templates']['Row']
type CommunicationTemplateInsert = Database['public']['Tables']['communication_templates']['Insert']
type CommunicationTemplateUpdate = Database['public']['Tables']['communication_templates']['Update']

type CommunicationTemplateFormState = {
  template_key: string
  channel: string
  title: string
  message_body: string
  automation_trigger_key: string
  is_active: boolean
}

const emptyTemplateForm: CommunicationTemplateFormState = {
  template_key: 'appointment_booked',
  channel: 'whatsapp',
  title: '',
  message_body: '',
  automation_trigger_key: '',
  is_active: true,
}

const recommendedTemplateKeys = [
  'appointment_booked',
  'appointment_reminder',
  'appointment_cancelled',
  'intake_required',
  'invoice_available',
  'payment_due',
  'payment_received',
  'statement_available',
  'feedback_available',
]

const channelOptions = ['whatsapp', 'email', 'sms', 'patient_link', 'internal']

function emptyToNull(value: string) {
  const trimmedValue = value.trim()
  return trimmedValue.length > 0 ? trimmedValue : null
}

function formatTemplateLabel(value: string) {
  return value.replaceAll('_', ' ')
}

function formFromTemplate(template: CommunicationTemplateRow | null): CommunicationTemplateFormState {
  if (!template) return emptyTemplateForm

  return {
    template_key: template.template_key,
    channel: template.channel,
    title: template.title,
    message_body: template.message_body,
    automation_trigger_key: template.automation_trigger_key ?? '',
    is_active: template.is_active,
  }
}

function toTemplatePayload(formState: CommunicationTemplateFormState): Omit<CommunicationTemplateInsert, 'tenant_id'> {
  return {
    template_key: formState.template_key.trim(),
    channel: formState.channel,
    title: formState.title.trim(),
    message_body: formState.message_body.trim(),
    automation_trigger_key: emptyToNull(formState.automation_trigger_key),
    is_active: formState.is_active,
  }
}

export function PracticeCommunicationTemplatesPage() {
  const { activeTenant } = useAuth()
  const authorization = useAuthorization()
  const canEditTemplates = authorization.hasPermission('tenant.practice.configure')
  const [templates, setTemplates] = useState<CommunicationTemplateRow[]>([])
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null)
  const [formState, setFormState] = useState<CommunicationTemplateFormState>(emptyTemplateForm)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [isEditing, setIsEditing] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [emailSettings, setEmailSettings] = useState<EmailSettingsRow | null>(null)
  const [emailSettingsUnavailable, setEmailSettingsUnavailable] = useState(false)
  const [savingEmailSettings, setSavingEmailSettings] = useState(false)

  const selectedTemplate = useMemo(
    () => templates.find((template) => template.id === selectedTemplateId) ?? null,
    [templates, selectedTemplateId],
  )
  const isCreating = !selectedTemplateId
  const showEditableFields = isCreating || isEditing
  const isReadOnly = !canEditTemplates || saving || (!isCreating && !isEditing)

  useEffect(() => {
    if (!activeTenant?.id) {
      setLoading(false)
      setLoadError('No active tenant workspace is selected.')
      return
    }

    if (!supabase) {
      setLoading(false)
      setLoadError('Supabase is not configured for this environment.')
      return
    }

    let isMounted = true
    const supabaseClient = supabase
    const tenantId = activeTenant.id

    async function loadTemplates() {
      setLoading(true)
      setLoadError('')

      const [templateResult, settingsResult] = await Promise.all([
        supabaseClient
        .from('communication_templates')
        .select(`
          id,
          tenant_id,
          practice_profile_id,
          template_key,
          channel,
          title,
          message_body,
          automation_trigger_key,
          is_active,
          metadata,
          created_at,
          updated_at,
          deleted_at
        `)
        .eq('tenant_id', tenantId)
        .is('deleted_at', null)
        .order('template_key', { ascending: true })
        .order('channel', { ascending: true }),
        supabaseClient
          .from('practice_email_settings')
          .select('id, tenant_id, practice_profile_id, appointment_booked_enabled, appointment_reminder_enabled, invoice_available_enabled, statement_available_enabled, payment_due_enabled, reminder_offset_hours, late_payment_first_offset_days, late_payment_repeat_interval_days, patient_link_require_code, metadata, created_at, updated_at, deleted_at')
          .eq('tenant_id', tenantId)
          .is('deleted_at', null)
          .maybeSingle(),
      ])
      const { data, error } = templateResult

      if (!isMounted) return

      if (settingsResult.error && /practice_email_settings|schema cache|does not exist/i.test(settingsResult.error.message)) {
        setEmailSettings(null)
        setEmailSettingsUnavailable(true)
      } else if (settingsResult.error) {
        setEmailSettingsUnavailable(false)
        setLoadError(settingsResult.error.message)
        setLoading(false)
        return
      } else {
        setEmailSettingsUnavailable(false)
        setEmailSettings((settingsResult.data as EmailSettingsRow | null) ?? null)
      }

      if (error) {
        setLoadError(error.message)
        setTemplates([])
        setSelectedTemplateId(null)
        setFormState(emptyTemplateForm)
        setLoading(false)
        return
      }

      setTemplates((data ?? []) as CommunicationTemplateRow[])
      setSelectedTemplateId(null)
      setFormState(emptyTemplateForm)
      setIsEditing(true)
      setLoading(false)
    }

    loadTemplates()

    return () => {
      isMounted = false
    }
  }, [activeTenant?.id])

  const updateField = <Field extends keyof CommunicationTemplateFormState>(field: Field, value: CommunicationTemplateFormState[Field]) => {
    setFormState((currentFormState) => ({ ...currentFormState, [field]: value }))
  }

  const startCreateTemplate = () => {
    setSelectedTemplateId(null)
    setFormState(emptyTemplateForm)
    setIsEditing(true)
  }

  const viewTemplate = (template: CommunicationTemplateRow) => {
    setSelectedTemplateId(template.id)
    setFormState(formFromTemplate(template))
    setIsEditing(false)
  }

  const saveTemplate = async () => {
    if (!activeTenant?.id || !supabase || !canEditTemplates) return

    if (!formState.template_key.trim() || !formState.title.trim() || !formState.message_body.trim()) {
      showErrorNotice('Template key, title and message body are required.')
      return
    }

    setSaving(true)

    const payload = toTemplatePayload(formState)

    const result = selectedTemplate?.id
      ? await supabase
          .from('communication_templates')
          .update(payload satisfies CommunicationTemplateUpdate)
          .eq('id', selectedTemplate.id)
          .eq('tenant_id', activeTenant.id)
          .select()
          .single()
      : await supabase
          .from('communication_templates')
          .insert({ ...payload, tenant_id: activeTenant.id })
          .select()
          .single()

    if (result.error) {
      showErrorNotice(result.error.message)
      setSaving(false)
      return
    }

    const savedTemplate = result.data as CommunicationTemplateRow
    setTemplates((currentTemplates) => {
      const nextTemplates = selectedTemplate?.id
        ? currentTemplates.map((template) => (template.id === savedTemplate.id ? savedTemplate : template))
        : [...currentTemplates, savedTemplate]

      return nextTemplates.sort((a, b) => a.template_key.localeCompare(b.template_key) || a.channel.localeCompare(b.channel))
    })
    setSelectedTemplateId(savedTemplate.id)
    setFormState(formFromTemplate(savedTemplate))
    showSuccessNotice(selectedTemplate?.id ? 'Communication template updated.' : 'Communication template created.')
    setIsEditing(false)
    setSaving(false)
  }

  const saveEmailSettings = async (patch: Partial<EmailSettingsRow>) => {
    if (!activeTenant?.id || !supabase || !canEditTemplates || savingEmailSettings || emailSettingsUnavailable) return
    const current = emailSettings
    const next = {
      appointment_booked_enabled: patch.appointment_booked_enabled ?? current?.appointment_booked_enabled ?? true,
      appointment_reminder_enabled: patch.appointment_reminder_enabled ?? current?.appointment_reminder_enabled ?? true,
      invoice_available_enabled: patch.invoice_available_enabled ?? current?.invoice_available_enabled ?? true,
      statement_available_enabled: patch.statement_available_enabled ?? current?.statement_available_enabled ?? true,
      payment_due_enabled: patch.payment_due_enabled ?? current?.payment_due_enabled ?? true,
      reminder_offset_hours: patch.reminder_offset_hours ?? current?.reminder_offset_hours ?? 24,
      late_payment_first_offset_days: patch.late_payment_first_offset_days ?? current?.late_payment_first_offset_days ?? 3,
      late_payment_repeat_interval_days: patch.late_payment_repeat_interval_days ?? current?.late_payment_repeat_interval_days ?? 14,
      patient_link_require_code: patch.patient_link_require_code ?? current?.patient_link_require_code ?? false,
    }
    if (next.reminder_offset_hours < 1 || next.reminder_offset_hours > 168) {
      showErrorNotice('The reminder must be between 1 and 168 hours before the appointment.')
      return
    }
    if (next.late_payment_first_offset_days < 1 || next.late_payment_first_offset_days > 90 || next.late_payment_repeat_interval_days < 1 || next.late_payment_repeat_interval_days > 90) {
      showErrorNotice('Late payment timing must be between 1 and 90 days.')
      return
    }

    setSavingEmailSettings(true)
    const result = current?.id
      ? await supabase.from('practice_email_settings').update(next).eq('id', current.id).eq('tenant_id', activeTenant.id).select('id, tenant_id, practice_profile_id, appointment_booked_enabled, appointment_reminder_enabled, invoice_available_enabled, statement_available_enabled, payment_due_enabled, reminder_offset_hours, late_payment_first_offset_days, late_payment_repeat_interval_days, patient_link_require_code, metadata, created_at, updated_at, deleted_at').single()
      : await supabase.from('practice_email_settings').insert({ ...next, tenant_id: activeTenant.id }).select('id, tenant_id, practice_profile_id, appointment_booked_enabled, appointment_reminder_enabled, invoice_available_enabled, statement_available_enabled, payment_due_enabled, reminder_offset_hours, late_payment_first_offset_days, late_payment_repeat_interval_days, patient_link_require_code, metadata, created_at, updated_at, deleted_at').single()
    setSavingEmailSettings(false)
    if (result.error || !result.data) {
      showErrorNotice(result.error?.message ?? 'Email settings could not be saved.')
      return
    }
    setEmailSettings(result.data as EmailSettingsRow)
    showSuccessNotice('Email settings saved.')
  }

  if (loading) {
    return <LoadingState title="Loading communication templates" description="Checking active tenant communication templates." />
  }

  if (loadError) {
    return (
      <ErrorState
        title="Communication templates unavailable"
        description={loadError}
        actions={!isSupabaseConfigured ? undefined : <Button variant="secondary" onClick={() => window.location.reload()}>Retry</Button>}
      />
    )
  }

  return (
    <div className="practice-communication-page">
      <Card className="practice-profile-summary">
        <div>
          <span>Communication templates</span>
          <h3>{activeTenant?.practice_name ?? 'Practice templates'}</h3>
          <p>
            Keep the wording for practice messages here. Appointment, invoice and payment emails are sent by the
            notification worker, not from this screen.
          </p>
        </div>
        <div className="practice-profile-summary-actions">
          <StatusBadge tone="info">{templates.length} templates</StatusBadge>
          {!canEditTemplates && <StatusBadge tone="warning">Read only</StatusBadge>}
        </div>
      </Card>

      <Card className="practice-profile-summary">
        <div>
          <span>Email notifications</span>
          <h3>What this practice sends</h3>
          {emailSettingsUnavailable ? (
            <p>Email settings appear after the notification database migration is applied. This screen does not send email.</p>
          ) : (
            <div className="settings-form-grid">
              <label className="practice-number-toggle"><input type="checkbox" checked={emailSettings?.appointment_booked_enabled ?? true} disabled={!canEditTemplates || savingEmailSettings} onChange={(event) => saveEmailSettings({ appointment_booked_enabled: event.target.checked })} /><span>Appointment booked</span></label>
              <label className="practice-number-toggle"><input type="checkbox" checked={emailSettings?.appointment_reminder_enabled ?? true} disabled={!canEditTemplates || savingEmailSettings} onChange={(event) => saveEmailSettings({ appointment_reminder_enabled: event.target.checked })} /><span>Appointment reminder</span></label>
              <label><span>Reminder hours before</span><input key={`reminder-${emailSettings?.reminder_offset_hours ?? 24}`} type="number" min={1} max={168} defaultValue={emailSettings?.reminder_offset_hours ?? 24} disabled={!canEditTemplates || savingEmailSettings} onBlur={(event) => saveEmailSettings({ reminder_offset_hours: Number(event.target.value) })} /></label>
              <label className="practice-number-toggle"><input type="checkbox" checked={emailSettings?.invoice_available_enabled ?? true} disabled={!canEditTemplates || savingEmailSettings} onChange={(event) => saveEmailSettings({ invoice_available_enabled: event.target.checked })} /><span>Invoice available</span></label>
              <label className="practice-number-toggle"><input type="checkbox" checked={emailSettings?.statement_available_enabled ?? true} disabled={!canEditTemplates || savingEmailSettings} onChange={(event) => saveEmailSettings({ statement_available_enabled: event.target.checked })} /><span>Statement available</span></label>
              <label className="practice-number-toggle"><input type="checkbox" checked={emailSettings?.payment_due_enabled ?? true} disabled={!canEditTemplates || savingEmailSettings} onChange={(event) => saveEmailSettings({ payment_due_enabled: event.target.checked })} /><span>Late payment reminder</span></label>
              <label><span>First reminder days after due date</span><input key={`late-first-${emailSettings?.late_payment_first_offset_days ?? 3}`} type="number" min={1} max={90} defaultValue={emailSettings?.late_payment_first_offset_days ?? 3} disabled={!canEditTemplates || savingEmailSettings} onBlur={(event) => saveEmailSettings({ late_payment_first_offset_days: Number(event.target.value) })} /></label>
              <label><span>Repeat every days while unpaid</span><input key={`late-repeat-${emailSettings?.late_payment_repeat_interval_days ?? 14}`} type="number" min={1} max={90} defaultValue={emailSettings?.late_payment_repeat_interval_days ?? 14} disabled={!canEditTemplates || savingEmailSettings} onBlur={(event) => saveEmailSettings({ late_payment_repeat_interval_days: Number(event.target.value) })} /></label>
              <label className="practice-number-toggle"><input type="checkbox" checked={emailSettings?.patient_link_require_code ?? false} disabled={!canEditTemplates || savingEmailSettings} onChange={(event) => saveEmailSettings({ patient_link_require_code: event.target.checked })} /><span>Ask for an email code before opening Patient Link</span></label>
            </div>
          )}
        </div>
      </Card>

      <div className="practice-locations-layout">
        <Card className="practice-locations-list-card">
          <div className="practice-locations-list-header">
            <div>
              <span>Template list</span>
              <h3>Templates</h3>
            </div>
            {canEditTemplates && (
              <Button variant="secondary" onClick={startCreateTemplate}>
                New Template
              </Button>
            )}
          </div>

          {templates.length === 0 ? (
            <EmptyState
              title="No templates yet"
              description="Create the first communication template for this tenant."
            />
          ) : (
            <div className="practice-location-cards">
              {templates.map((template) => (
                <button
                  className={selectedTemplateId === template.id ? 'active' : ''}
                  type="button"
                  onClick={() => viewTemplate(template)}
                  key={template.id}
                >
                  <div>
                    <strong>{template.title}</strong>
                    <span>{formatTemplateLabel(template.template_key)} · {formatTemplateLabel(template.channel)}</span>
                  </div>
                  <div className="practice-location-card-badges">
                    <StatusBadge tone={template.is_active ? 'success' : 'neutral'}>
                      {template.is_active ? 'Active' : 'Inactive'}
                    </StatusBadge>
                  </div>
                </button>
              ))}
            </div>
          )}
        </Card>

        <Card className="practice-profile-form-card">
          <div className="practice-profile-form-header">
            <div>
              <span>{isCreating ? 'Create template' : isEditing ? 'Edit template' : 'Saved template'}</span>
              <h3>{isCreating ? 'New communication template' : formState.title || 'Template details'}</h3>
            </div>
            {canEditTemplates && !isCreating && (
              <EditSaveControls
                isEditing={isEditing}
                isSaving={saving}
                onEdit={() => setIsEditing(true)}
                onSave={saveTemplate}
                editLabel="Edit communication template"
                saveLabel="Save communication template"
              />
            )}
            {canEditTemplates && isCreating && (
              <Button disabled={saving} onClick={saveTemplate}>
                {saving ? 'Saving' : 'Save Template'}
              </Button>
            )}
          </div>

          <div className="settings-form-grid practice-communication-form">
            <EditableField label="Template key" isEditing={showEditableFields} value={formatTemplateLabel(formState.template_key)}>
              <select value={formState.template_key} disabled={isReadOnly} onChange={(event) => updateField('template_key', event.target.value)}>
                {recommendedTemplateKeys.map((templateKey) => (
                  <option value={templateKey} key={templateKey}>{formatTemplateLabel(templateKey)}</option>
                ))}
              </select>
            </EditableField>
            <EditableField label="Channel" isEditing={showEditableFields} value={formatTemplateLabel(formState.channel)}>
              <select value={formState.channel} disabled={isReadOnly} onChange={(event) => updateField('channel', event.target.value)}>
                {channelOptions.map((channel) => (
                  <option value={channel} key={channel}>{formatTemplateLabel(channel)}</option>
                ))}
              </select>
            </EditableField>
            <EditableField label="Automation trigger key" isEditing={showEditableFields} value={formState.automation_trigger_key}>
              <input value={formState.automation_trigger_key} disabled={isReadOnly} onChange={(event) => updateField('automation_trigger_key', event.target.value)} />
            </EditableField>
            <EditableField label="Status" isEditing={showEditableFields} value={formState.is_active ? 'Active' : 'Inactive'}>
              <select value={formState.is_active ? 'active' : 'inactive'} disabled={isReadOnly} onChange={(event) => updateField('is_active', event.target.value === 'active')}>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </EditableField>
            <EditableField className="wide-field" label="Title" isEditing={showEditableFields} value={formState.title}>
              <input value={formState.title} disabled={isReadOnly} onChange={(event) => updateField('title', event.target.value)} />
            </EditableField>
            <EditableField className="wide-field" label="Message body" isEditing={showEditableFields} value={formState.message_body}>
              <textarea value={formState.message_body} disabled={isReadOnly} onChange={(event) => updateField('message_body', event.target.value)} />
            </EditableField>
          </div>

          <Card className="practice-template-preview">
            <span>Message preview</span>
            <strong>{formState.title || 'Template title'}</strong>
            <p>{formState.message_body || 'Message body will preview here.'}</p>
          </Card>

        </Card>
      </div>
    </div>
  )
}

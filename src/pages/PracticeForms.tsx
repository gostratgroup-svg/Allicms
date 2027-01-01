import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '../auth/AuthContext'
import { useAuthorization } from '../auth/permissions'
import { EmptyState, ErrorState, LoadingState } from '../components/UiState'
import { Button, Card, StatusBadge } from '../components/ui'
import { showErrorNotice, showSuccessNotice } from '../lib/appNotice'
import {
  PRACTICE_FORM_PURPOSES,
  PRACTICE_FORM_QUESTION_TYPES,
  STANDARD_ONBOARDING_FIELDS,
  emptyPracticeFormQuestion,
  matchStandardOnboardingField,
  moveQuestion,
  type PracticeFormPurpose,
  type PracticeFormQuestionDraft,
  type PracticeFormQuestionType,
  type PracticeFormSummary,
} from '../lib/practiceForms'
import { isSupabaseConfigured, supabase } from '../lib/supabase'

type FormEditorState = {
  id: string
  name: string
  description: string
  purpose: PracticeFormPurpose
  is_active: boolean
  include_in_patient_link_onboarding: boolean
  questions: PracticeFormQuestionDraft[]
}

const emptyEditor: FormEditorState = {
  id: '',
  name: '',
  description: '',
  purpose: 'intake',
  is_active: true,
  include_in_patient_link_onboarding: false,
  questions: [emptyPracticeFormQuestion(1)],
}

export function PracticeFormsPage({
  previewForms,
  previewEditor,
}: {
  previewForms?: PracticeFormSummary[]
  previewEditor?: FormEditorState | {
    id: string
    name: string
    description: string
    purpose: PracticeFormPurpose
    is_active: boolean
    include_in_patient_link_onboarding: boolean
    questions: PracticeFormQuestionDraft[]
  }
} = {}) {
  const { activeTenant } = useAuth()
  const authorization = useAuthorization()
  const canConfigure = previewForms ? true : authorization.hasPermission('tenant.practice.configure')
  const [forms, setForms] = useState<PracticeFormSummary[]>(previewForms ?? [])
  const [editor, setEditor] = useState<FormEditorState>(previewEditor ?? emptyEditor)
  const [loading, setLoading] = useState(!previewForms)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const selectedId = editor.id

  async function loadForms() {
    if (previewForms || !activeTenant?.id || !supabase) return
    setLoading(true)
    const result = await supabase.rpc('list_practice_forms', { target_tenant_id: activeTenant.id })
    setLoading(false)
    if (result.error) {
      setError(/practice_forms|schema cache|does not exist/i.test(result.error.message)
        ? 'Forms appear after the practice forms migration is applied.'
        : result.error.message)
      return
    }
    setForms(Array.isArray(result.data) ? result.data as PracticeFormSummary[] : [])
  }

  useEffect(() => {
    void loadForms()
  }, [activeTenant?.id, previewForms])

  async function openForm(formId: string) {
    if (previewForms) return
    if (!supabase) return
    const result = await supabase.rpc('get_practice_form', { target_form_id: formId })
    if (result.error) {
      showErrorNotice(result.error.message)
      return
    }
    const payload = result.data as { form?: FormEditorState; questions?: PracticeFormQuestionDraft[] } | null
    if (!payload?.form) return
    setEditor({
      id: payload.form.id,
      name: payload.form.name,
      description: payload.form.description ?? '',
      purpose: payload.form.purpose,
      is_active: payload.form.is_active,
      include_in_patient_link_onboarding: payload.form.include_in_patient_link_onboarding,
      questions: (payload.questions ?? []).map((question, index) => ({
        ...emptyPracticeFormQuestion(index + 1),
        ...question,
        help_text: question.help_text ?? '',
        options: Array.isArray(question.options) ? question.options.map(String) : [],
        profile_field_key: question.profile_field_key ?? '',
      })),
    })
  }

  function updateQuestion(index: number, patch: Partial<PracticeFormQuestionDraft>) {
    setEditor((current) => ({
      ...current,
      questions: current.questions.map((question, questionIndex) => questionIndex === index ? { ...question, ...patch } : question),
    }))
  }

  async function saveForm() {
    if (previewForms) {
      showSuccessNotice('Preview form saved.')
      return
    }
    if (!activeTenant?.id || !supabase || !canConfigure) return
    setSaving(true)
    const result = await supabase.rpc('save_practice_form', {
      target_tenant_id: activeTenant.id,
      form_input: {
        id: editor.id || null,
        name: editor.name,
        description: editor.description,
        purpose: editor.purpose,
        is_active: editor.is_active,
        include_in_patient_link_onboarding: editor.include_in_patient_link_onboarding,
      },
      questions_input: editor.questions.map((question, index) => ({
        ...question,
        display_order: index + 1,
        question_key: question.question_key || `q${index + 1}`,
      })),
    })
    setSaving(false)
    if (result.error) {
      showErrorNotice(result.error.message)
      return
    }
    showSuccessNotice('Form saved as a new version.')
    await loadForms()
    const payload = result.data as { form?: { id?: string } } | null
    if (payload?.form?.id) await openForm(payload.form.id)
  }

  const purposeLabel = useMemo(() => editor.purpose.replaceAll('_', ' '), [editor.purpose])

  if (!canConfigure) return <ErrorState title="Forms unavailable" description="Only practice admins can manage forms." />
  if (loading) return <LoadingState title="Loading forms" description="Checking practice forms." />

  return (
    <div className="practice-forms-layout">
      <Card>
        <div className="practice-profile-form-header">
          <div><span>Practice Setup</span><h3>Forms</h3></div>
          <Button variant="secondary" onClick={() => setEditor({ ...emptyEditor, questions: [emptyPracticeFormQuestion(1)] })}>New form</Button>
        </div>
        {error && <p>{error}</p>}
        {forms.length === 0 ? (
          <EmptyState title="No forms yet" description="Create an onboarding, intake or assessment form for Patient Link and bookings." />
        ) : (
          <div className="practice-forms-list">
            {forms.map((form) => (
              <button className={selectedId === form.id ? 'active' : ''} type="button" key={form.id} onClick={() => void openForm(form.id)}>
                <strong>{form.name}</strong>
                <span>{form.purpose} · v{form.current_version_number}</span>
                <StatusBadge tone={form.is_active ? 'success' : 'neutral'}>{form.is_active ? 'Active' : 'Inactive'}</StatusBadge>
              </button>
            ))}
          </div>
        )}
      </Card>

      <Card className="practice-profile-form-card">
        <div className="practice-profile-form-header">
          <div>
            <span>{purposeLabel}</span>
            <h3>{editor.name || 'New form'}</h3>
          </div>
          <Button disabled={saving} onClick={() => void saveForm()}>{saving ? 'Saving' : 'Save form'}</Button>
        </div>
        <div className="settings-form-grid">
          <label><span>Name</span><input value={editor.name} onChange={(event) => setEditor((current) => ({ ...current, name: event.target.value }))} /></label>
          <label><span>Purpose</span>
            <select value={editor.purpose} onChange={(event) => setEditor((current) => ({ ...current, purpose: event.target.value as PracticeFormPurpose }))}>
              {PRACTICE_FORM_PURPOSES.map((purpose) => <option value={purpose} key={purpose}>{purpose}</option>)}
            </select>
          </label>
          <label className="wide-field"><span>Description</span><textarea value={editor.description} onChange={(event) => setEditor((current) => ({ ...current, description: event.target.value }))} /></label>
          <label className="practice-number-toggle"><input type="checkbox" checked={editor.is_active} onChange={(event) => setEditor((current) => ({ ...current, is_active: event.target.checked }))} /><span>Active</span></label>
          <label className="practice-number-toggle"><input type="checkbox" checked={editor.include_in_patient_link_onboarding} onChange={(event) => setEditor((current) => ({ ...current, include_in_patient_link_onboarding: event.target.checked }))} /><span>Include in Patient Link onboarding</span></label>
        </div>

        <div className="practice-forms-list">
          {editor.questions.map((question, index) => {
            const match = question.question_type !== 'profile_field' ? matchStandardOnboardingField(question.question_text) : null
            return (
              <article className="practice-form-question" key={`${question.question_key}-${index}`}>
                <label><span>Question</span><input value={question.question_text} onChange={(event) => updateQuestion(index, { question_text: event.target.value })} /></label>
                <label><span>Type</span>
                  <select value={question.question_type} onChange={(event) => updateQuestion(index, { question_type: event.target.value as PracticeFormQuestionType })}>
                    {PRACTICE_FORM_QUESTION_TYPES.filter((type) => type !== 'profile_field').map((type) => <option value={type} key={type}>{type.replaceAll('_', ' ')}</option>)}
                    <option value="profile_field">Patient profile field</option>
                  </select>
                </label>
                <label><span>Help text</span><input value={question.help_text} onChange={(event) => updateQuestion(index, { help_text: event.target.value })} /></label>
                {(question.question_type === 'single_choice' || question.question_type === 'multiple_choice') && (
                  <label><span>Choices, one per line</span><textarea value={question.options.join('\n')} onChange={(event) => updateQuestion(index, { options: event.target.value.split('\n').map((item) => item.trim()).filter(Boolean) })} /></label>
                )}
                {question.question_type === 'profile_field' && (
                  <label><span>Profile field</span>
                    <select value={question.profile_field_key} onChange={(event) => updateQuestion(index, { profile_field_key: event.target.value })}>
                      <option value="">Select field</option>
                      {STANDARD_ONBOARDING_FIELDS.map((field) => <option value={field.key} key={field.key}>{field.label}</option>)}
                    </select>
                  </label>
                )}
                <label className="practice-number-toggle"><input type="checkbox" checked={question.is_required} onChange={(event) => updateQuestion(index, { is_required: event.target.checked })} /><span>Required</span></label>
                <label className="practice-number-toggle"><input type="checkbox" checked={question.is_active} onChange={(event) => updateQuestion(index, { is_active: event.target.checked })} /><span>Active</span></label>
                {match && (
                  <div className="practice-form-question-warning">
                    <span>This looks like the standard onboarding field “{match.label}”, which Patient Link already captures.</span>
                    <Button variant="secondary" onClick={() => updateQuestion(index, { question_type: 'profile_field', profile_field_key: match.key, question_text: match.label })}>Use patient profile field instead</Button>
                  </div>
                )}
                <div className="onboarding-outstanding-actions">
                  <Button variant="secondary" onClick={() => setEditor((current) => ({ ...current, questions: moveQuestion(current.questions, index, -1) }))}>Move up</Button>
                  <Button variant="secondary" onClick={() => setEditor((current) => ({ ...current, questions: moveQuestion(current.questions, index, 1) }))}>Move down</Button>
                  <Button variant="secondary" onClick={() => setEditor((current) => ({ ...current, questions: current.questions.filter((_, questionIndex) => questionIndex !== index) }))}>Remove</Button>
                </div>
              </article>
            )
          })}
        </div>
        <Button variant="secondary" onClick={() => setEditor((current) => ({ ...current, questions: [...current.questions, emptyPracticeFormQuestion(current.questions.length + 1)] }))}>Add question</Button>
        <div className="consent-placeholder-slot">Consent, POPIA and privacy will be added here as a later onboarding step.</div>
      </Card>
    </div>
  )
}

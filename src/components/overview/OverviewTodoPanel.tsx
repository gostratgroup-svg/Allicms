import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../../auth/AuthContext'
import { useAuthorization } from '../../auth/permissions'
import { ErrorState, LoadingState } from '../UiState'
import { Button, Card, StatusBadge } from '../ui'
import type { Database } from '../../lib/database.types'
import { formatDateInTimeZone, getPracticeTimeZone } from '../../lib/overview'
import { beginOverviewRefresh, endOverviewRefresh, OVERVIEW_REFRESH_EVENT } from '../../lib/overviewRefresh'
import { buildPersonalTodoInsert, openPersonalTodoCount, personalTodoSaveErrorMessage } from '../../lib/personalTodos'
import {
  buildPersonalTodoHistoryEvent,
  formatHistoryActorName,
  recordPatientHistoryEvent,
  voidPersonalTodoHistoryEvent,
} from '../../lib/patientHistory'
import { selectOverviewTodos, todoKindLabel, type OverviewTodoItem } from '../../lib/overviewTodos'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'
import { SessionWrapUpWizard } from '../SessionWrapUpWizard'
import { WrapUpTodayButton } from '../WrapUpTodayButton'
import { WrapUpTodayQueue } from '../WrapUpTodayQueue'
import { PersonalTodoList, type PersonalTodoPatient, type PersonalTodoRow } from './PersonalTodoList'
import { TodoTaskModal } from './TodoTaskModal'

type PatientRow = Pick<Database['public']['Tables']['patients']['Row'], 'id' | 'first_name' | 'last_name' | 'preferred_name' | 'created_at'>
type BookingRow = Pick<Database['public']['Tables']['bookings']['Row'], 'id' | 'patient_id' | 'therapist_profile_id' | 'booking_status' | 'start_at' | 'end_at'>
type SessionRow = Pick<Database['public']['Tables']['sessions']['Row'], 'id' | 'booking_id' | 'patient_id' | 'therapist_profile_id' | 'session_status' | 'scheduled_end_at' | 'completed_at' | 'scheduled_start_at'>
type TherapistRow = Pick<Database['public']['Tables']['therapist_profiles']['Row'], 'id' | 'user_id' | 'is_active'>
type ClinicalNoteRow = Pick<Database['public']['Tables']['clinical_notes']['Row'], 'booking_id' | 'session_id' | 'note_type' | 'note_status'>
type SessionNoteRow = Pick<Database['public']['Tables']['session_notes']['Row'], 'session_id' | 'metadata'>
type InvoiceRow = Pick<Database['public']['Tables']['invoices']['Row'], 'id' | 'patient_id' | 'session_id' | 'invoice_status' | 'issued_at' | 'invoice_date' | 'draft_created_at' | 'invoice_number' | 'draft_reference'>
type UserTodoRow = Pick<Database['public']['Tables']['user_todos']['Row'], 'id' | 'title' | 'due_date' | 'patient_id' | 'completed_at' | 'created_at'>

type TodoTab = 'practice' | 'mine'

type OverviewTodoPanelProps = {
  previewItems?: OverviewTodoItem[]
  previewOpenItemId?: string
  previewNoteBody?: string
  previewPersonalTodos?: PersonalTodoRow[]
  previewPatients?: PersonalTodoPatient[]
  previewTab?: TodoTab
  previewPatientPickerOpen?: boolean
  previewWrapUpCount?: number
}

export function OverviewTodoPanel({
  previewItems,
  previewOpenItemId,
  previewNoteBody,
  previewPersonalTodos,
  previewPatients,
  previewTab,
  previewPatientPickerOpen,
  previewWrapUpCount,
}: OverviewTodoPanelProps) {
  const { activeTenant, identityLoading, user, profile } = useAuth()
  const authorization = useAuthorization()
  const canViewClinical = authorization.hasPermission('tenant.clinical.view') && !authorization.isSuperAdmin
  const canManageFinance = authorization.hasPermission('tenant.finance.manage')
  const canWrapUp = authorization.hasRole('admin', 'finance', 'therapist', 'receptionist')
  const timeZone = getPracticeTimeZone(activeTenant?.time_zone)
  const todayKey = formatDateInTimeZone(new Date(), timeZone)
  const previewMode = Boolean(previewItems || previewPersonalTodos)

  const [tab, setTab] = useState<TodoTab>(previewTab ?? 'practice')
  const [loading, setLoading] = useState(!previewMode)
  const [loadError, setLoadError] = useState('')
  const [items, setItems] = useState<OverviewTodoItem[]>(previewItems ?? [])
  const [personalTodos, setPersonalTodos] = useState<PersonalTodoRow[]>(previewPersonalTodos ?? [])
  const [patients, setPatients] = useState<PersonalTodoPatient[]>(previewPatients ?? [])
  const [selectedItem, setSelectedItem] = useState<OverviewTodoItem | null>(
    previewItems?.find((item) => item.id === previewOpenItemId) ?? null,
  )
  const [completingIds, setCompletingIds] = useState<string[]>([])
  const [savingPersonal, setSavingPersonal] = useState(false)
  const [wrapUpTodayOpen, setWrapUpTodayOpen] = useState(false)
  const [wrapUpItem, setWrapUpItem] = useState<OverviewTodoItem | null>(null)
  const [wrapUpReloadKey, setWrapUpReloadKey] = useState(0)

  const loadTodos = useCallback(async (options?: { refresh?: boolean }) => {
    if (previewMode) {
      setItems(previewItems ?? [])
      setPersonalTodos(previewPersonalTodos ?? [])
      setPatients(previewPatients ?? [])
      setLoading(false)
      return
    }
    if (!activeTenant?.id || !supabase) {
      setItems([])
      setPersonalTodos([])
      setLoading(false)
      setLoadError(isSupabaseConfigured ? '' : 'Supabase is not configured for this workspace yet.')
      return
    }

    if (!options?.refresh) setLoading(true)
    setLoadError('')
    const tenantId = activeTenant.id
    const ownerId = profile?.id ?? user?.id

    try {
      const [
        patientsResult,
        bookingsResult,
        sessionsResult,
        therapistsResult,
        notesResult,
        skippedResult,
        invoicesResult,
        personalResult,
      ] = await Promise.all([
        supabase.from('patients').select('id, first_name, last_name, preferred_name, created_at').eq('tenant_id', tenantId).is('deleted_at', null).order('created_at', { ascending: false }),
        supabase.from('bookings').select('id, patient_id, therapist_profile_id, booking_status, start_at, end_at').eq('tenant_id', tenantId).is('deleted_at', null),
        supabase.from('sessions').select('id, booking_id, patient_id, therapist_profile_id, session_status, scheduled_end_at, completed_at, scheduled_start_at').eq('tenant_id', tenantId).is('deleted_at', null),
        supabase.from('therapist_profiles').select('id, user_id, is_active').eq('tenant_id', tenantId).is('deleted_at', null),
        canViewClinical
          ? supabase.from('clinical_notes').select('booking_id, session_id, note_type, note_status').eq('tenant_id', tenantId).is('deleted_at', null).eq('note_type', 'process_note')
          : Promise.resolve({ data: [] as ClinicalNoteRow[], error: null }),
        canViewClinical
          ? supabase.from('session_notes').select('session_id, metadata').eq('tenant_id', tenantId).eq('note_type', 'other').is('deleted_at', null).contains('metadata', { task_type: 'process_note', disposition: 'skipped' })
          : Promise.resolve({ data: [] as SessionNoteRow[], error: null }),
        canWrapUp || canManageFinance
          ? supabase.from('invoices').select('id, patient_id, session_id, invoice_status, issued_at, invoice_date, draft_created_at, invoice_number, draft_reference').eq('tenant_id', tenantId).is('deleted_at', null)
          : Promise.resolve({ data: [] as InvoiceRow[], error: null }),
        ownerId
          ? supabase.from('user_todos').select('id, title, due_date, patient_id, completed_at, created_at').eq('tenant_id', tenantId).eq('user_id', ownerId).is('deleted_at', null)
          : Promise.resolve({ data: [] as UserTodoRow[], error: null }),
      ])

      const firstError = patientsResult.error || bookingsResult.error || sessionsResult.error || therapistsResult.error || notesResult.error || skippedResult.error || invoicesResult.error
      if (firstError) throw firstError
      const personalTodosUnavailable = Boolean(
        personalResult.error
        && /user_todos|schema cache|does not exist/i.test(personalResult.error.message),
      )
      if (personalResult.error && !personalTodosUnavailable) throw personalResult.error

      const nextPatients = (patientsResult.data ?? []) as PatientRow[]
      const therapists = (therapistsResult.data ?? []) as TherapistRow[]
      const therapistProfileId = therapists.find((therapist) => therapist.user_id === user?.id && therapist.is_active)?.id ?? null

      setPatients(nextPatients)
      setPersonalTodos(personalTodosUnavailable ? [] : (personalResult.data ?? []) as PersonalTodoRow[])
      setItems(selectOverviewTodos({
        patients: nextPatients,
        bookings: (bookingsResult.data ?? []) as BookingRow[],
        sessions: (sessionsResult.data ?? []) as SessionRow[],
        clinicalNotes: (notesResult.data ?? []) as ClinicalNoteRow[],
        skippedNotes: (skippedResult.data ?? []) as SessionNoteRow[],
        invoices: (invoicesResult.data ?? []) as InvoiceRow[],
        scope: {
          role: authorization.role,
          therapistProfileId,
          canViewClinical,
          canManageFinance,
          canWrapUp,
        },
        todayKey,
        timeZone,
      }))
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'To do items could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [activeTenant?.id, authorization.role, canManageFinance, canViewClinical, canWrapUp, previewItems, previewMode, previewPatients, previewPersonalTodos, profile?.id, timeZone, todayKey, user?.id])

  useEffect(() => {
    if (identityLoading) return
    void loadTodos()
  }, [identityLoading, loadTodos])

  useEffect(() => {
    if (previewMode) return
    const refresh = () => {
      beginOverviewRefresh()
      void loadTodos({ refresh: true }).finally(() => endOverviewRefresh())
    }
    window.addEventListener(OVERVIEW_REFRESH_EVENT, refresh)
    return () => window.removeEventListener(OVERVIEW_REFRESH_EVENT, refresh)
  }, [loadTodos, previewMode])

  const finishItem = (item: OverviewTodoItem) => {
    setSelectedItem(null)
    setCompletingIds((current) => [...current, item.id])
    window.setTimeout(() => {
      setItems((current) => current.filter((entry) => entry.id !== item.id))
      setCompletingIds((current) => current.filter((id) => id !== item.id))
      if (!previewMode) void loadTodos()
    }, 420)
  }

  const addPersonalTodo = async (input: { title: string; dueDate: string; patientId: string }) => {
    const optimistic: PersonalTodoRow = {
      id: `temp-${Date.now()}`,
      title: input.title,
      due_date: input.dueDate || null,
      patient_id: input.patientId || null,
      completed_at: null,
      created_at: new Date().toISOString(),
    }
    setPersonalTodos((current) => [optimistic, ...current])
    if (previewMode) return

    const authUserId = user?.id
    if (!supabase || !activeTenant?.id || !authUserId) {
      setPersonalTodos((current) => current.filter((item) => item.id !== optimistic.id))
      throw new Error('Sign in again to save this to-do.')
    }

    setSavingPersonal(true)
    try {
      const payload = buildPersonalTodoInsert({
        tenantId: activeTenant.id,
        userId: authUserId,
        title: input.title,
        dueDate: input.dueDate,
        patientId: input.patientId,
      })
      const result = await supabase.from('user_todos').insert(payload).select('id, title, due_date, patient_id, completed_at, created_at').single()
      if (result.error) throw result.error
      setPersonalTodos((current) => current.map((item) => item.id === optimistic.id ? result.data as PersonalTodoRow : item))
    } catch (error) {
      setPersonalTodos((current) => current.filter((item) => item.id !== optimistic.id))
      throw new Error(personalTodoSaveErrorMessage(error))
    } finally {
      setSavingPersonal(false)
    }
  }

  const togglePersonalTodo = async (todo: PersonalTodoRow) => {
    const completedAt = todo.completed_at ? null : new Date().toISOString()
    if (previewMode) {
      setPersonalTodos((current) => current.map((item) => item.id === todo.id ? { ...item, completed_at: completedAt } : item))
      return
    }
    if (!supabase || !activeTenant?.id) return
    setSavingPersonal(true)
    try {
      const result = await supabase.from('user_todos').update({ completed_at: completedAt }).eq('id', todo.id).eq('tenant_id', activeTenant.id).is('deleted_at', null)
      if (result.error) throw result.error
      setPersonalTodos((current) => current.map((item) => item.id === todo.id ? { ...item, completed_at: completedAt } : item))
      try {
        if (completedAt && todo.patient_id) {
          const historyEvent = buildPersonalTodoHistoryEvent({
            tenantId: activeTenant.id,
            patientId: todo.patient_id,
            todoId: todo.id,
            title: todo.title,
            actorName: formatHistoryActorName(profile),
            actorProfileId: user?.id ?? profile?.id ?? null,
            completedAt,
          })
          if (historyEvent) await recordPatientHistoryEvent(supabase, historyEvent)
        } else if (!completedAt) {
          await voidPersonalTodoHistoryEvent(supabase, activeTenant.id, todo.id)
        }
      } catch {
        // The to-do itself is already saved; history can be retried by refreshing.
      }
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'The personal to-do could not be updated.')
    } finally {
      setSavingPersonal(false)
    }
  }

  const editPersonalTodo = async (todo: PersonalTodoRow, input: { title: string; dueDate: string; patientId: string }) => {
    const nextTitle = input.title.trim()
    if (!nextTitle) return
    if (previewMode) {
      setPersonalTodos((current) => current.map((item) => item.id === todo.id ? { ...item, title: nextTitle, due_date: input.dueDate || null, patient_id: input.patientId || null } : item))
      return
    }
    if (!supabase || !activeTenant?.id) return
    setSavingPersonal(true)
    try {
      const result = await supabase.from('user_todos').update({
        title: nextTitle,
        due_date: input.dueDate || null,
        patient_id: input.patientId || null,
      }).eq('id', todo.id).eq('tenant_id', activeTenant.id).is('deleted_at', null)
      if (result.error) throw result.error
      setPersonalTodos((current) => current.map((item) => item.id === todo.id ? { ...item, title: nextTitle, due_date: input.dueDate || null, patient_id: input.patientId || null } : item))
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'The personal to-do could not be updated.')
    } finally {
      setSavingPersonal(false)
    }
  }

  const deletePersonalTodo = async (todo: PersonalTodoRow) => {
    if (previewMode) {
      setPersonalTodos((current) => current.filter((item) => item.id !== todo.id))
      return
    }
    if (!supabase || !activeTenant?.id) return
    setSavingPersonal(true)
    try {
      const result = await supabase.from('user_todos').update({ deleted_at: new Date().toISOString() }).eq('id', todo.id).eq('tenant_id', activeTenant.id).is('deleted_at', null)
      if (result.error) throw result.error
      setPersonalTodos((current) => current.filter((item) => item.id !== todo.id))
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'The personal to-do could not be deleted.')
    } finally {
      setSavingPersonal(false)
    }
  }

  const practiceItems = previewMode
    ? items.filter((item) => {
      if (item.kind !== 'wrap_up_session' || !item.occurredAt) return true
      return formatDateInTimeZone(new Date(item.occurredAt), timeZone) !== todayKey
    })
    : items
  const practiceCount = practiceItems.length
  const personalCount = openPersonalTodoCount(personalTodos)

  return (
    <Card className="overview-panel overview-todo-panel" aria-label="To do">
      <div className="overview-todo-tab-row">
        <div className="overview-todo-tabs" role="tablist" aria-label="To do lists">
          <button type="button" role="tab" aria-selected={tab === 'practice'} className={tab === 'practice' ? 'active' : ''} onClick={() => setTab('practice')}>
            Practice actions
            <span className="overview-todo-tab-count">{practiceCount}</span>
          </button>
          <button type="button" role="tab" aria-selected={tab === 'mine'} className={tab === 'mine' ? 'active' : ''} onClick={() => setTab('mine')}>
            My To Do’s
            <span className="overview-todo-tab-count">{personalCount}</span>
          </button>
        </div>
        {tab === 'practice' && (
          <WrapUpTodayButton
            className="overview-wrap-up-today"
            previewCount={previewMode ? (previewWrapUpCount ?? 0) : undefined}
            reloadKey={wrapUpReloadKey}
            onClick={() => setWrapUpTodayOpen(true)}
          />
        )}
      </div>

      {loading ? (
        <LoadingState title="Loading to do" description="Checking unfinished notes, wrap-up sessions and personal items." />
      ) : loadError ? (
        <ErrorState title="To do unavailable" description={loadError} actions={<Button variant="secondary" onClick={() => void loadTodos()}>Try again</Button>} />
      ) : tab === 'practice' ? (
        practiceItems.length ? (
          <div className="overview-todo-items" role="list">
            {practiceItems.map((item) => {
              const completing = completingIds.includes(item.id)
              return (
                <button
                  type="button"
                  role="listitem"
                  className={`overview-todo-item ${completing ? 'is-complete' : ''}`.trim()}
                  key={item.id}
                  onClick={() => {
                    if (completing) return
                    if (item.kind === 'wrap_up_session') setWrapUpItem(item)
                    else setSelectedItem(item)
                  }}
                >
                  <span className={`overview-todo-kind is-${item.kind}`}>{todoKindLabel(item.kind)}</span>
                  <span className="overview-todo-copy">
                    <strong>{item.title}</strong>
                    <small>{item.patientName}</small>
                  </span>
                  <time>{item.occurredAt ? formatDateInTimeZone(new Date(item.occurredAt), timeZone) : 'No date'}</time>
                  {completing && <StatusBadge tone="success">Done</StatusBadge>}
                </button>
              )
            })}
          </div>
        ) : (
          <p className="overview-todo-empty">All caught up</p>
        )
      ) : (
        <PersonalTodoList
          todos={personalTodos}
          patients={patients}
          todayKey={previewMode ? '2026-12-28' : todayKey}
          saving={savingPersonal}
          previewPatientPickerOpen={previewPatientPickerOpen}
          onAdd={addPersonalTodo}
          onToggle={togglePersonalTodo}
          onEdit={editPersonalTodo}
          onDelete={deletePersonalTodo}
        />
      )}

      {wrapUpTodayOpen && (
        <WrapUpTodayQueue
          onClose={() => {
            setWrapUpTodayOpen(false)
            setWrapUpReloadKey((current) => current + 1)
            if (!previewMode) void loadTodos()
          }}
          onQueueChange={() => {
            setWrapUpReloadKey((current) => current + 1)
            if (!previewMode) void loadTodos()
          }}
        />
      )}

      {wrapUpItem?.sessionId && (
        <SessionWrapUpWizard
          sessionId={previewMode ? undefined : wrapUpItem.sessionId}
          bookingId={previewMode ? undefined : wrapUpItem.bookingId}
          preview={previewMode ? {
            patientName: wrapUpItem.patientName,
            practiceName: 'Harbour Kids Therapy',
            recipientEmail: 'jordan.cole@example.test',
            destination: 'Added to the monthly statement',
            invoiceLines: [{
              id: 'line-preview',
              procedure_name: 'Speech therapy session',
              procedure_code: 'ST-45',
              quantity: 1,
              unit_price: 850,
              line_total: 850,
            }],
            invoiceTotal: 850,
            startStep: 'invoice',
          } : undefined}
          onClose={() => {
            setWrapUpItem(null)
            if (!previewMode) void loadTodos()
          }}
          onInvoiceChange={(invoice) => {
            if (!invoice.issued_at) return
            const finished = wrapUpItem
            setWrapUpItem(null)
            finishItem(finished)
          }}
        />
      )}

      {selectedItem && (
        <TodoTaskModal
          item={selectedItem}
          previewNoteBody={previewNoteBody}
          onClose={() => {
            setSelectedItem(null)
            if (!previewMode) void loadTodos()
          }}
          onFinished={finishItem}
        />
      )}
    </Card>
  )
}

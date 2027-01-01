import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../lib/database.types'
import { createHelpRecordingStore, helpRecordingIds } from './data'

type Row = Record<string, unknown>
type Filter = (row: Row) => boolean

const SESSION_KEY = 'allidesk-help-recording-session'

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function nowIso() {
  return new Date().toISOString()
}

function makeId(prefix: string) {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`
}

class HelpQuery implements PromiseLike<{ data: unknown; error: null | { message: string } }> {
  private filters: Filter[] = []
  private orders: Array<{ column: string; ascending: boolean }> = []
  private limitCount: number | null = null
  private action: 'select' | 'insert' | 'update' | 'delete' = 'select'
  private payload: Row | Row[] | null = null
  private returning = false
  private singleMode: 'many' | 'single' | 'maybe' = 'many'
  private nestedTenant = false

  constructor(
    private readonly table: string,
    private readonly store: Record<string, Row[]>,
  ) {}

  select(columns?: string) {
    if (this.action !== 'select') this.returning = true
    if (columns?.includes('tenant:tenants')) this.nestedTenant = true
    return this
  }

  insert(payload: Row | Row[]) {
    this.action = 'insert'
    this.payload = payload
    return this
  }

  update(payload: Row) {
    this.action = 'update'
    this.payload = payload
    return this
  }

  delete() {
    this.action = 'delete'
    return this
  }

  eq(column: string, value: unknown) {
    this.filters.push((row) => row[column] === value)
    return this
  }

  neq(column: string, value: unknown) {
    this.filters.push((row) => row[column] !== value)
    return this
  }

  is(column: string, value: unknown) {
    this.filters.push((row) => (value === null ? row[column] == null : row[column] === value))
    return this
  }

  in(column: string, values: unknown[]) {
    this.filters.push((row) => values.includes(row[column]))
    return this
  }

  gte(column: string, value: string) {
    this.filters.push((row) => String(row[column] ?? '') >= value)
    return this
  }

  gt(column: string, value: string) {
    this.filters.push((row) => String(row[column] ?? '') > value)
    return this
  }

  lt(column: string, value: string) {
    this.filters.push((row) => String(row[column] ?? '') < value)
    return this
  }

  lte(column: string, value: string) {
    this.filters.push((row) => String(row[column] ?? '') <= value)
    return this
  }

  contains(column: string, value: Record<string, unknown>) {
    this.filters.push((row) => {
      const current = row[column]
      if (!current || typeof current !== 'object' || Array.isArray(current)) return false
      return Object.entries(value).every(([key, expected]) => (current as Record<string, unknown>)[key] === expected)
    })
    return this
  }

  order(column: string, options?: { ascending?: boolean }) {
    this.orders.push({ column, ascending: options?.ascending !== false })
    return this
  }

  limit(count: number) {
    this.limitCount = count
    return this
  }

  maybeSingle() {
    this.singleMode = 'maybe'
    return this
  }

  single() {
    this.singleMode = 'single'
    return this
  }

  then<TResult1 = { data: unknown; error: null | { message: string } }, TResult2 = never>(
    onfulfilled?: ((value: { data: unknown; error: null | { message: string } }) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ) {
    return this.execute().then(onfulfilled, onrejected)
  }

  private rows() {
    if (!this.store[this.table]) this.store[this.table] = []
    return this.store[this.table]
  }

  private matched() {
    return this.rows().filter((row) => this.filters.every((filter) => filter(row)))
  }

  private withNested(rows: Row[]) {
    if (!this.nestedTenant) return rows
    const tenants = this.store.tenants ?? []
    return rows.map((row) => ({
      ...row,
      tenant: tenants.find((tenant) => tenant.id === row.tenant_id) ?? null,
    }))
  }

  private finish(rows: Row[]) {
    let next = this.withNested(rows)
    this.orders.forEach(({ column, ascending }) => {
      next = [...next].sort((left, right) => {
        const a = String((left as Row)[column] ?? '')
        const b = String((right as Row)[column] ?? '')
        return ascending ? a.localeCompare(b) : b.localeCompare(a)
      })
    })
    if (this.limitCount != null) next = next.slice(0, this.limitCount)
    if (this.singleMode === 'single') {
      if (next.length !== 1) return { data: null, error: { message: 'Expected a single row.' } }
      return { data: clone(next[0]), error: null }
    }
    if (this.singleMode === 'maybe') {
      return { data: next[0] ? clone(next[0]) : null, error: null }
    }
    return { data: clone(next), error: null }
  }

  private async execute() {
    if (this.action === 'select') return this.finish(this.matched())

    if (this.action === 'insert') {
      const incoming = Array.isArray(this.payload) ? this.payload : [this.payload ?? {}]
      const created = incoming.map((row) => ({
        id: typeof row.id === 'string' ? row.id : makeId(this.table),
        created_at: nowIso(),
        updated_at: nowIso(),
        deleted_at: null,
        ...row,
      }))
      this.rows().push(...created)
      return this.returning || this.singleMode !== 'many' ? this.finish(created) : { data: clone(created), error: null }
    }

    const matched = this.matched()
    if (this.action === 'update') {
      matched.forEach((row) => Object.assign(row, this.payload ?? {}, { updated_at: nowIso() }))
      return this.returning || this.singleMode !== 'many' ? this.finish(matched) : { data: clone(matched), error: null }
    }

    matched.forEach((row) => {
      row.deleted_at = nowIso()
    })
    return { data: clone(matched), error: null }
  }
}

function createSession() {
  return {
    access_token: 'help-recording-token',
    refresh_token: 'help-recording-refresh',
    expires_in: 3600,
    token_type: 'bearer',
    user: {
      id: helpRecordingIds.profileId,
      email: 'lebo.mokoena@harbourkids.example',
      app_metadata: {},
      user_metadata: {},
      aud: 'authenticated',
      created_at: nowIso(),
    },
  }
}

export function createHelpRecordingClient(): SupabaseClient<Database> {
  const store = createHelpRecordingStore()
  const listeners = new Set<(event: string, session: unknown) => void>()

  const readSession = () => {
    const raw = window.localStorage.getItem(SESSION_KEY)
    if (raw) return JSON.parse(raw) as ReturnType<typeof createSession>
    const session = createSession()
    window.localStorage.setItem(SESSION_KEY, JSON.stringify(session))
    return session
  }

  const client = {
    from(table: string) {
      return new HelpQuery(table, store)
    },
    rpc(fn: string, args: Record<string, unknown> = {}) {
      return Promise.resolve(handleRpc(store, fn, args))
    },
    auth: {
      getSession: async () => ({ data: { session: readSession() }, error: null }),
      onAuthStateChange: (callback: (event: string, session: unknown) => void) => {
        listeners.add(callback)
        callback('SIGNED_IN', readSession())
        return { data: { subscription: { unsubscribe: () => listeners.delete(callback) } } }
      },
      signInWithPassword: async () => {
        const session = createSession()
        window.localStorage.setItem(SESSION_KEY, JSON.stringify(session))
        listeners.forEach((listener) => listener('SIGNED_IN', session))
        return { data: { session, user: session.user }, error: null }
      },
      signOut: async () => {
        window.localStorage.removeItem(SESSION_KEY)
        listeners.forEach((listener) => listener('SIGNED_OUT', null))
        return { error: null }
      },
      resetPasswordForEmail: async () => ({ data: {}, error: null }),
      updateUser: async () => ({ data: { user: readSession().user }, error: null }),
    },
    storage: {
      from: () => ({
        upload: async () => ({ data: { path: 'help-recording' }, error: null }),
        createSignedUrl: async () => ({ data: { signedUrl: '' }, error: null }),
        download: async () => ({ data: null, error: { message: 'No file in recording mode.' } }),
        remove: async () => ({ data: [], error: null }),
      }),
    },
    functions: {
      invoke: async () => ({ data: {}, error: null }),
    },
  }

  return client as unknown as SupabaseClient<Database>
}

function handleRpc(store: Record<string, Row[]>, fn: string, args: Record<string, unknown>) {
  if (fn === 'get_practice_setup_checklist') {
    return { data: { required: false, musts_done: true }, error: null }
  }
  if (fn === 'practice_bookings_locked') {
    return { data: false, error: null }
  }
  if (fn === 'create_session_from_booking') {
    const booking = (store.bookings ?? []).find((row) => row.id === args.target_booking_id)
    if (!booking) return { data: null, error: { message: 'Booking not found.' } }
    const existing = (store.sessions ?? []).find((row) => row.booking_id === booking.id && row.deleted_at == null)
    if (existing) return { data: [{ session_id: existing.id, created_session: false }], error: null }
    const sessionId = makeId('ses')
    store.sessions.push({
      id: sessionId,
      tenant_id: booking.tenant_id,
      booking_id: booking.id,
      patient_id: booking.patient_id,
      therapist_profile_id: booking.therapist_profile_id,
      practice_location_id: booking.practice_location_id,
      session_status: 'not_started',
      scheduled_start_at: booking.start_at,
      scheduled_end_at: booking.end_at,
      timezone: booking.timezone,
      room_label: booking.room_label,
      metadata: {},
      deleted_at: null,
      created_at: nowIso(),
      updated_at: nowIso(),
    })
    return { data: [{ session_id: sessionId, created_session: true }], error: null }
  }
  if (fn === 'complete_session') {
    const session = (store.sessions ?? []).find((row) => row.id === args.target_session_id)
    if (!session) return { data: null, error: { message: 'Session not found.' } }
    session.session_status = 'completed'
    session.completed_at = nowIso()
    session.attendance_outcome = args.attendance_outcome_input ?? 'attended'
    session.session_outcome = args.session_outcome_input ?? 'completed_as_planned'
    session.actual_start_at = args.actual_start_at_input ?? session.scheduled_start_at
    session.actual_end_at = args.actual_end_at_input ?? session.scheduled_end_at
    session.operational_summary = args.operational_summary_input ?? 'Session completed as planned.'
    session.updated_at = nowIso()
    store.session_workflow_events.push({
      id: makeId('swe'),
      tenant_id: session.tenant_id,
      session_id: session.id,
      booking_id: session.booking_id,
      patient_id: session.patient_id,
      event_type: 'draft_invoice_requested',
      event_status: 'processed',
      payload: {},
      deleted_at: null,
      created_at: nowIso(),
      updated_at: nowIso(),
    })
    return { data: [{ completed_session: true, session_id: session.id }], error: null }
  }
  if (fn === 'cancel_session' || fn === 'record_session_no_show') {
    const session = (store.sessions ?? []).find((row) => row.id === args.target_session_id)
    if (session) {
      session.session_status = fn === 'cancel_session' ? 'cancelled' : 'no_show'
      session.updated_at = nowIso()
    }
    return { data: [{ session_id: args.target_session_id }], error: null }
  }
  if (fn === 'create_draft_invoice_from_session') {
    const session = (store.sessions ?? []).find((row) => row.id === args.target_session_id)
    const existing = (store.invoices ?? []).find((row) => row.session_id === args.target_session_id)
    if (existing) return { data: [{ invoice_id: existing.id, created_invoice: false }], error: null }
    const invoiceId = makeId('inv')
    store.invoices.push({
      id: invoiceId,
      tenant_id: helpRecordingIds.tenantId,
      patient_id: session?.patient_id ?? 'pat-ami',
      session_id: args.target_session_id,
      invoice_status: 'ready_to_confirm',
      payment_status: 'unpaid',
      balance_due: 850,
      invoice_date: helpRecordingIds.today,
      due_date: helpRecordingIds.today,
      invoice_number: null,
      draft_reference: 'DR-1099',
      currency_code: 'ZAR',
      reconciliation_required: false,
      deleted_at: null,
      created_at: nowIso(),
      updated_at: nowIso(),
    })
    return { data: [{ invoice_id: invoiceId, created_invoice: true }], error: null }
  }
  if (fn === 'confirm_invoice') {
    const invoice = (store.invoices ?? []).find((row) => row.id === args.target_invoice_id)
    if (!invoice) return { data: null, error: { message: 'Invoice not found.' } }
    invoice.invoice_status = 'confirmed'
    invoice.invoice_number = invoice.invoice_number ?? 'INV-1101'
    invoice.confirmed_at = nowIso()
    invoice.updated_at = nowIso()
    return { data: [{ invoice_id: invoice.id, invoice_number: invoice.invoice_number, confirmed_invoice: true }], error: null }
  }
  if (fn === 'issue_invoice') {
    const invoice = (store.invoices ?? []).find((row) => row.id === args.target_invoice_id)
    if (!invoice) return { data: null, error: { message: 'Invoice not found.' } }
    invoice.invoice_status = 'issued'
    invoice.issued_at = nowIso()
    invoice.patient_link_visible = true
    invoice.updated_at = nowIso()
    return { data: [{ invoice_id: invoice.id }], error: null }
  }
  if (fn === 'create_clinical_note_draft') {
    const noteId = makeId('note')
    const versionId = makeId('ver')
    store.clinical_notes.push({
      id: noteId,
      tenant_id: args.target_tenant_id,
      patient_id: args.target_patient_id,
      note_type: args.note_type_input,
      note_status: 'draft',
      note_title: args.note_title_input,
      deleted_at: null,
      created_at: nowIso(),
      updated_at: nowIso(),
    })
    store.clinical_note_versions.push({
      id: versionId,
      clinical_note_id: noteId,
      free_text_content: args.free_text_content_input,
      deleted_at: null,
    })
    return { data: [{ clinical_note_id: noteId, clinical_note_version_id: versionId }], error: null }
  }
  if (fn === 'save_clinical_note_free_text_draft' || fn === 'finalise_clinical_note_version') {
    return { data: [{ ok: true }], error: null }
  }
  if (fn === 'record_payment') {
    return { data: [{ payment_id: makeId('pay') }], error: null }
  }
  if (fn === 'save_practice_vat_setting') {
    return { data: { ok: true }, error: null }
  }
  return { data: [], error: null }
}

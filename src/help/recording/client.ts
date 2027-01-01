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

function handleRpc(store: Record<string, Row[]>, fn: string, args: Record<string, unknown>): { data: unknown; error: { message: string } | null } {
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
    const bookingProcedures = (store.booking_procedures ?? []).filter((row) => row.booking_id === booking.id && row.deleted_at == null)
    bookingProcedures.forEach((procedure) => {
      store.session_procedures.push({
        id: makeId('sp'),
        tenant_id: booking.tenant_id,
        session_id: sessionId,
        booking_procedure_id: procedure.id,
        price_list_id: procedure.price_list_id,
        price_list_item_id: procedure.price_list_item_id,
        procedure_name: procedure.procedure_name,
        procedure_code: procedure.procedure_code,
        description: procedure.description,
        unit_price: procedure.unit_price,
        quantity: procedure.quantity,
        discount_amount: procedure.discount_amount ?? 0,
        adjustment_amount: procedure.adjustment_amount ?? 0,
        line_total: procedure.line_total,
        duration_minutes: procedure.duration_minutes,
        currency_code: procedure.currency_code ?? 'ZAR',
        is_billable: procedure.is_billable !== false,
        differs_from_booking: false,
        change_reason: null,
        metadata: {},
        deleted_at: null,
        created_at: nowIso(),
        updated_at: nowIso(),
      })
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
    const booking = (store.bookings ?? []).find((row) => row.id === session.booking_id)
    if (booking) {
      booking.booking_status = 'completed'
      booking.completed_at = nowIso()
      booking.updated_at = nowIso()
    }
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
    return { data: [{ completed_session: true, session_id: session.id, session_status: 'completed' }], error: null }
  }
  if (fn === 'cancel_session' || fn === 'record_session_no_show') {
    const session = (store.sessions ?? []).find((row) => row.id === args.target_session_id)
    if (session) {
      session.session_status = fn === 'cancel_session' ? 'cancelled' : 'no_show'
      session.updated_at = nowIso()
      const booking = (store.bookings ?? []).find((row) => row.id === session.booking_id)
      if (booking) {
        booking.booking_status = fn === 'cancel_session' ? 'cancelled' : 'no_show'
        booking.cancellation_reason = fn === 'cancel_session' ? (args.cancellation_reason_input ?? booking.cancellation_reason) : booking.cancellation_reason
        booking.cancelled_at = fn === 'cancel_session' ? nowIso() : booking.cancelled_at
        booking.no_show_at = fn === 'record_session_no_show' ? nowIso() : booking.no_show_at
        booking.updated_at = nowIso()
      }
    }
    return { data: [{ session_id: args.target_session_id }], error: null }
  }
  if (fn === 'prepare_wrap_up_invoice') {
    const created = handleRpc(store, 'create_draft_invoice_from_session', { target_session_id: args.target_session_id })
    if (created.error) return created
    const createdRows = Array.isArray(created.data) ? created.data as Array<{ invoice_id?: string }> : []
    const invoiceId = createdRows[0]?.invoice_id
    const invoice = (store.invoices ?? []).find((row) => row.id === invoiceId)
    const patient = (store.patients ?? []).find((row) => row.id === invoice?.patient_id)
    const patientName = [patient?.first_name, patient?.last_name].filter(Boolean).join(' ') || 'Amina Cole'
    const billingComplete = Boolean(patientName && (patient?.email || patient?.phone))
    return {
      data: [{
        invoice_id: invoiceId,
        invoice_status: invoice?.invoice_status ?? 'ready_to_confirm',
        patient_name: patientName,
        billing_complete: billingComplete,
        billing_notice: billingComplete ? null : 'Billing details are incomplete.',
      }],
      error: null,
    }
  }
  if (fn === 'confirm_and_issue_wrap_up_invoice') {
    const invoice = (store.invoices ?? []).find((row) => row.id === args.target_invoice_id)
    if (!invoice) return { data: null, error: { message: 'Invoice not found.' } }
    const patient = (store.patients ?? []).find((row) => row.id === invoice.patient_id)
    invoice.invoice_status = 'awaiting_payment'
    invoice.invoice_number = invoice.invoice_number ?? 'INV-1102'
    invoice.confirmed_at = nowIso()
    invoice.issued_at = nowIso()
    invoice.patient_link_visible = true
    invoice.updated_at = nowIso()
    const delivery = {
      emailed: false,
      recipient_email: patient?.email ?? null,
      added_to_statement: true,
      statement_month: 'January',
    }
    invoice.metadata = {
      ...(invoice.metadata && typeof invoice.metadata === 'object' && !Array.isArray(invoice.metadata) ? invoice.metadata : {}),
      delivery,
    }
    return {
      data: [{
        invoice_id: invoice.id,
        invoice_number: invoice.invoice_number,
        invoice_status: invoice.invoice_status,
        confirmed_at: invoice.confirmed_at,
        issued_at: invoice.issued_at,
        delivery,
      }],
      error: null,
    }
  }
  if (fn === 'create_draft_invoice_from_session') {
    const session = (store.sessions ?? []).find((row) => row.id === args.target_session_id)
    const existing = (store.invoices ?? []).find((row) => row.session_id === args.target_session_id)
    if (existing) return { data: [{ invoice_id: existing.id, created_invoice: false }], error: null }
    const invoiceId = makeId('inv')
    const patient = (store.patients ?? []).find((row) => row.id === session?.patient_id)
    const patientName = [patient?.first_name, patient?.last_name].filter(Boolean).join(' ') || 'Amina Cole'
    const procedures = (store.session_procedures ?? []).filter((row) => row.session_id === args.target_session_id && row.deleted_at == null)
    const lines = (procedures.length ? procedures : [{
      procedure_name: 'Occupational therapy session',
      procedure_code: 'OT001',
      description: 'Occupational therapy session',
      quantity: 1,
      unit_price: 850,
      line_total: 850,
    }]).map((procedure, index) => ({
      id: makeId('line'),
      tenant_id: helpRecordingIds.tenantId,
      invoice_id: invoiceId,
      source_session_procedure_id: procedure.id ?? null,
      procedure_name: procedure.procedure_name,
      procedure_code: procedure.procedure_code,
      description: procedure.description ?? procedure.procedure_name,
      quantity: procedure.quantity ?? 1,
      unit_price: procedure.unit_price ?? 850,
      discount_amount: 0,
      adjustment_amount: 0,
      tax_rate: 0,
      line_total: procedure.line_total ?? 850,
      line_order: index + 1,
      service_date: helpRecordingIds.today,
      change_reason: 'Session procedures',
      icd10_code: '',
      deleted_at: null,
      created_at: nowIso(),
      updated_at: nowIso(),
    }))
    const total = lines.reduce((sum, line) => sum + Number(line.line_total ?? 0), 0)
    store.invoices.push({
      id: invoiceId,
      tenant_id: helpRecordingIds.tenantId,
      patient_id: session?.patient_id ?? 'pat-ami',
      session_id: args.target_session_id,
      invoice_status: 'ready_to_confirm',
      payment_status: 'unpaid',
      amount_paid: 0,
      balance_due: total,
      total_amount: total,
      subtotal_amount: total,
      invoice_date: helpRecordingIds.today,
      due_date: helpRecordingIds.today,
      payment_terms_days: 14,
      invoice_number: null,
      draft_reference: 'DR-1099',
      currency_code: 'ZAR',
      reconciliation_required: false,
      therapist_profile_id: session?.therapist_profile_id ?? null,
      deleted_at: null,
      created_at: nowIso(),
      updated_at: nowIso(),
    })
    store.invoice_lines.push(...lines)
    store.invoice_party_snapshots.push({
      id: makeId('party'),
      tenant_id: helpRecordingIds.tenantId,
      invoice_id: invoiceId,
      patient_display_name: patientName,
      patient_full_name: patientName,
      billing_contact_name: patientName,
      responsible_party_name: patientName,
      billing_email: patient?.email ?? null,
      deleted_at: null,
      created_at: nowIso(),
      updated_at: nowIso(),
    })
    store.invoice_issuer_snapshots.push({
      id: makeId('issuer'),
      tenant_id: helpRecordingIds.tenantId,
      invoice_id: invoiceId,
      practice_trading_name: 'Harbour Kids Therapy',
      practice_legal_name: 'Harbour Kids Therapy',
      practice_name: 'Harbour Kids Therapy',
      practice_email: 'hello@harbourkids.example',
      practice_phone: '0210003003',
      bank_name: 'Example Bank',
      bank_account_number: '123456789',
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
    invoice.invoice_status = 'awaiting_payment'
    invoice.issued_at = nowIso()
    invoice.patient_link_visible = true
    invoice.updated_at = nowIso()
    return { data: [{ invoice_id: invoice.id, issued_invoice: true }], error: null }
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
      tenant_id: args.target_tenant_id,
      clinical_note_id: noteId,
      free_text_content: args.free_text_content_input,
      note_status: 'draft',
      deleted_at: null,
    })
    const createdNote = store.clinical_notes.find((row) => row.id === noteId)
    const encounter = (store.clinical_encounters ?? []).find((row) => row.id === args.clinical_encounter_id_input)
    if (createdNote) {
      createdNote.session_id = args.session_id_input ?? encounter?.session_id ?? createdNote.session_id ?? null
      createdNote.clinical_encounter_id = args.clinical_encounter_id_input ?? createdNote.clinical_encounter_id ?? null
      createdNote.note_status = 'draft'
      createdNote.latest_version_id = versionId
    }
    const createdVersion = store.clinical_note_versions.find((row) => row.id === versionId)
    if (createdVersion) createdVersion.version_number = 1
    return { data: [{ clinical_note_id: noteId, clinical_note_version_id: versionId }], error: null }
  }
  if (fn === 'save_clinical_note_free_text_draft') {
    const version = (store.clinical_note_versions ?? []).find((row) => row.id === args.target_note_version_id)
    if (version) version.free_text_content = args.free_text_content_input ?? version.free_text_content
    return { data: [{ ok: true }], error: null }
  }
  if (fn === 'finalise_clinical_note_version') {
    const version = (store.clinical_note_versions ?? []).find((row) => row.id === args.target_note_version_id)
    if (version) version.note_status = 'finalised'
    const note = (store.clinical_notes ?? []).find((row) => row.id === version?.clinical_note_id || row.latest_version_id === args.target_note_version_id)
    if (note) {
      note.note_status = 'finalised'
      note.finalised_at = nowIso()
    }
    return { data: [{ ok: true }], error: null }
  }
  if (fn === 'record_payment') {
    const paymentId = makeId('pay')
    const amount = Number(args.amount_input ?? 0)
    const invoice = (store.invoices ?? []).find((row) => row.id === args.primary_invoice_id_input)
    store.payments.push({
      id: paymentId,
      tenant_id: args.target_tenant_id,
      patient_id: args.patient_id_input ?? invoice?.patient_id ?? null,
      financial_account_id: args.financial_account_id_input ?? null,
      amount,
      payment_status: 'allocated',
      payment_date: args.payment_date_input ?? helpRecordingIds.today,
      payment_method: args.payment_method_input ?? 'eft',
      payer_name: args.payer_name_input ?? 'Harbour family',
      payment_reference: args.payment_reference_input ?? null,
      currency_code: args.currency_code_input ?? 'ZAR',
      deleted_at: null,
      created_at: nowIso(),
      updated_at: nowIso(),
    })
    if (invoice) {
      const nextBalance = Math.max(0, Number(invoice.balance_due ?? 0) - amount)
      invoice.amount_paid = Number(invoice.amount_paid ?? 0) + amount
      invoice.balance_due = nextBalance
      invoice.payment_status = nextBalance === 0 ? 'paid' : 'partially_paid'
      invoice.invoice_status = nextBalance === 0 ? 'paid' : 'partially_paid'
      invoice.updated_at = nowIso()
    }
    return { data: [{ payment_id: paymentId, payment_status: 'allocated' }], error: null }
  }
  if (fn === 'create_document_upload_intent') {
    const documentId = makeId('doc')
    const objectPath = `help-recording/${documentId}.pdf`
    store.document_files.push({
      id: documentId,
      tenant_id: args.target_tenant_id,
      patient_id: args.target_patient_id ?? null,
      document_category: args.target_document_category,
      bucket_id: args.target_bucket_id,
      object_path: objectPath,
      original_filename: args.original_filename_input ?? 'statement.pdf',
      content_type: args.content_type_input ?? 'application/pdf',
      file_size_bytes: args.file_size_bytes_input ?? 0,
      sharing_scope: args.sharing_scope_input ?? 'internal',
      deleted_at: null,
      created_at: nowIso(),
      updated_at: nowIso(),
    })
    return { data: [{ document_file_id: documentId, bucket_id: args.target_bucket_id, object_path: objectPath }], error: null }
  }
  if (fn === 'finalise_document_upload') {
    const document = (store.document_files ?? []).find((row) => row.id === args.target_document_file_id)
    return { data: document ? [document] : [], error: document ? null : { message: 'Document upload could not be finalised.' } }
  }
  if (fn === 'archive_document_file') {
    return { data: [{ ok: true }], error: null }
  }
  if (fn === 'save_practice_vat_setting') {
    return { data: { ok: true }, error: null }
  }
  if (fn === 'soft_delete_booking_procedures') {
    const ids = Array.isArray(args.p_booking_procedure_ids) ? args.p_booking_procedure_ids : []
    for (const procedure of store.booking_procedures ?? []) {
      if (ids.includes(procedure.id)) procedure.deleted_at = nowIso()
    }
    return { data: [{ ok: true }], error: null }
  }
  if (fn === 'soft_delete_booking_note') {
    return { data: [{ ok: true }], error: null }
  }
  return { data: [], error: null }
}

import { FormEvent, useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Navigate, NavLink, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom'
import { EmptyState } from '../components/UiState'
import { Button, Card } from '../components/ui'
import { capitalizeDisplayName, coarseUserAgent, patientLinkGreetingName, patientLinkPatientDisplayName, patientLinkSessionExpiryDelayMs, patientLinkShouldRedirectToOnboarding } from '../lib/patientLinkAccess'
import { buildInvoicePdfDefinition, safePdfFilename, type InvoicePdfIssuer, type InvoicePdfParty } from '../lib/invoicePdf'
import { buildFinancialPdfFile } from '../lib/financePdf'
import { formatInvoiceLineCode } from '../lib/icd10'
import { medicalAidFromContext } from '../lib/invoiceDocument'
import { patientLinkThemeStyle, resolvePatientLinkTheme } from '../lib/patientLinkBranding'
import { resolvePracticeLogoSrc } from '../lib/storageDocuments'
import { isSupabaseConfigured, supabase } from '../lib/supabase'
import type { Json } from '../lib/database.types'
import { PatientLinkOnboardingFlow } from '../components/PatientLinkOnboardingFlow'
import type { PracticeFormQuestionDraft } from '../lib/practiceForms'

export type PatientLinkContext = {
  access_state: string
  public_identifier?: string
  session_token?: string
  requires_intake?: boolean
  require_code?: boolean
  practice?: PracticeSummary
  branding?: BrandingSummary
}

export type PatientLinkForm = {
  form_id: string
  name: string
  description?: string | null
  questions: Array<{
    question_key: string
    question_type: PracticeFormQuestionDraft['question_type']
    question_text: string
    help_text: string
    is_required: boolean
    options: string[]
    profile_value?: string | null
  }>
}

export type PatientLinkIntake = {
  ok?: boolean
  requires_intake?: boolean
  details_submitted?: boolean
  details_prefilled?: boolean
  requires_forms?: boolean
  forms?: PatientLinkForm[]
  patient?: {
    first_name?: string | null
    last_name?: string | null
    preferred_name?: string | null
    date_of_birth?: string | null
    email?: string | null
    phone?: string | null
    patient_type?: string | null
  }
  address?: {
    address_line_1?: string | null
    address_line_2?: string | null
    suburb?: string | null
    city?: string | null
    province?: string | null
    postal_code?: string | null
  }
  medical_aid?: {
    has_medical_aid?: boolean
    medical_aid_name?: string | null
    medical_aid_number?: string | null
    medical_aid_plan?: string | null
    medical_aid_dependant_code?: string | null
    main_member_name?: string | null
  }
  guardian?: {
    full_name?: string | null
    relationship_to_patient?: string | null
    email?: string | null
    phone?: string | null
  }
}

export type PatientLinkPortalData = {
  access_state: string
  session?: {
    expires_at?: string
    last_activity_at?: string
  }
  selected_patient?: {
    public_identifier: string
    display_name: string
    patient_number?: string | null
    patient_type?: string | null
  }
  accessible_patients?: Array<{
    public_identifier: string
    display_name: string
    patient_type?: string | null
  }>
  practice?: PracticeSummary
  branding?: BrandingSummary
  overview?: {
    next_appointment?: AppointmentSummary | null
    outstanding_balance?: number
  }
  appointments?: AppointmentSummary[]
  invoices?: InvoiceSummary[]
  receipts?: ReceiptSummary[]
  consents?: ConsentSummary[]
}

export type PracticeSummary = {
  display_name?: string | null
  legal_name?: string | null
  trading_name?: string | null
  email?: string | null
  phone?: string | null
  website?: string | null
  country?: string | null
  location?: {
    name?: string | null
    address_line_1?: string | null
    address_line_2?: string | null
    suburb?: string | null
    city?: string | null
    province?: string | null
    postal_code?: string | null
    country?: string | null
    phone?: string | null
    email?: string | null
  }
}

export type BrandingSummary = {
  logo_url?: string | null
  primary_colour?: string | null
  secondary_colour?: string | null
  accent_colour?: string | null
  patient_link_branding_enabled?: boolean | null
}

type AppointmentSummary = {
  id?: string
  date?: string | null
  start_at?: string | null
  end_at?: string | null
  duration_minutes?: number | null
  status?: string | null
  appointment_type?: string | null
  mode?: string | null
  title?: string | null
  notes?: string | null
  therapist_name?: string | null
  location_name?: string | null
  room_label?: string | null
  booking_status?: string | null
  patient_facing_title?: string | null
  patient_facing_notes?: string | null
}

type InvoiceSummary = {
  id?: string
  invoice_number?: string | null
  invoice_status?: string | null
  payment_status?: string | null
  service_date?: string | null
  invoice_date?: string | null
  issued_at?: string | null
  due_date?: string | null
  currency_code?: string | null
  total_amount?: number | null
  amount_paid?: number | null
  balance_due?: number | null
  subtotal_amount?: number | null
  tax_total?: number | null
  party?: InvoicePdfParty | null
  issuer?: InvoicePdfIssuer | null
  lines?: InvoiceLineSummary[]
}

type InvoiceLineSummary = {
  procedure_name?: string | null
  procedure_code?: string | null
  description?: string | null
  service_date?: string | null
  quantity?: number | null
  unit_price?: number | null
  tax_amount?: number | null
  line_total?: number | null
  line_type?: string | null
  icd10_code?: string | null
  currency_code?: string | null
}

type ReceiptSummary = {
  id?: string
  receipt_number?: string | null
  receipt_status?: string | null
  receipt_date?: string | null
  issued_at?: string | null
  payment_amount?: number | null
  currency_code?: string | null
  payment_method?: string | null
  payment_reference?: string | null
  allocation_snapshot?: Json
}

type ConsentSummary = {
  consent_type?: string | null
  consent_status?: string | null
  consent_version?: string | null
  signed_by_name?: string | null
  signed_by_relationship?: string | null
  accepted_at?: string | null
  source?: string | null
}

type VerificationStatus = 'idle' | 'requesting' | 'requested' | 'verifying' | 'error'
type PublicVerificationResponse = {
  requested?: boolean
  challenge_id?: string
  expires_at?: string
  delivery_deferred?: boolean
  delivery_status?: string
  rate_limited?: boolean
  retry_after_seconds?: number
  error?: string
}

const patientLinkSessionPrefix = 'allidesk.patientLinkSession.'
const patientLinkPublicIdPrefix = 'allidesk.patientLinkPublicId.'
const genericVerificationError = 'We could not verify access. Please check the code or request a new verification code.'

function getStoredSession(accessToken: string) {
  try {
    return window.localStorage.getItem(`${patientLinkSessionPrefix}${accessToken}`) ?? ''
  } catch {
    return ''
  }
}

function getStoredPublicIdentifier(accessToken: string) {
  try {
    return window.localStorage.getItem(`${patientLinkPublicIdPrefix}${accessToken}`) ?? ''
  } catch {
    return ''
  }
}

function storeSession(accessToken: string, token: string, publicIdentifier: string) {
  try {
    window.localStorage.setItem(`${patientLinkSessionPrefix}${accessToken}`, token)
    window.localStorage.setItem(`${patientLinkPublicIdPrefix}${accessToken}`, publicIdentifier)
  } catch {
    // Storage can be blocked in private contexts. The in-memory state still works for this page lifecycle.
  }
}

function clearStoredSession(accessToken: string) {
  try {
    window.localStorage.removeItem(`${patientLinkSessionPrefix}${accessToken}`)
    window.localStorage.removeItem(`${patientLinkPublicIdPrefix}${accessToken}`)
  } catch {
    // Ignore storage cleanup failures.
  }
}

function createRandomToken() {
  const bytes = new Uint8Array(32)
  window.crypto.getRandomValues(bytes)
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function parseJsonObject<T>(value: Json | null): T | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  return value as T
}

export function PatientLinkPortal({ preview }: { preview?: PatientLinkPreviewState } = {}) {
  const { publicIdentifier: accessToken = '' } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const [context, setContext] = useState<PatientLinkContext | null>(preview?.context ?? null)
  const [portalData, setPortalData] = useState<PatientLinkPortalData | null>(preview?.portalData ?? null)
  const [intake, setIntake] = useState<PatientLinkIntake | null>(preview?.intake ?? null)
  const [intakeSaving, setIntakeSaving] = useState(false)
  const [sessionToken, setSessionToken] = useState(() => preview?.sessionToken ?? (accessToken ? getStoredSession(accessToken) : ''))
  const [linkPublicIdentifier, setLinkPublicIdentifier] = useState(() => preview?.publicIdentifier ?? (accessToken ? getStoredPublicIdentifier(accessToken) : ''))
  const [selectedPublicIdentifier, setSelectedPublicIdentifier] = useState(() => preview?.publicIdentifier ?? (accessToken ? getStoredPublicIdentifier(accessToken) : ''))
  const [loadingContext, setLoadingContext] = useState(() => !preview)
  const [loadingPortal, setLoadingPortal] = useState(false)
  const [refreshingPortal, setRefreshingPortal] = useState(false)
  const [intakeLoadFailed, setIntakeLoadFailed] = useState(false)
  const [error, setError] = useState('')
  const [previewOnboardingDone, setPreviewOnboardingDone] = useState(preview?.view !== 'intake')
  const [onboardingNotice, setOnboardingNotice] = useState(preview?.view === 'complete')
  const portalRequestRef = useRef(0)
  const selectedPublicIdentifierRef = useRef(selectedPublicIdentifier)
  const portalDataRef = useRef(portalData)
  const intakeRef = useRef(intake)
  const contextRef = useRef(context)
  const loadPortalRef = useRef<(token?: string, selected?: string) => Promise<void>>(async () => {})
  selectedPublicIdentifierRef.current = selectedPublicIdentifier
  portalDataRef.current = portalData
  intakeRef.current = intake
  contextRef.current = context

  const branding = portalData?.branding ?? context?.branding
  const theme = resolvePatientLinkTheme(branding)
  const practiceName = portalData?.practice?.display_name ?? context?.practice?.display_name ?? 'Your practice'
  const storedLogoUrl = portalData?.branding?.logo_url ?? context?.branding?.logo_url ?? ''
  const [logoSrc, setLogoSrc] = useState('')

  useEffect(() => {
    let cancelled = false
    if (preview?.logoSrc) {
      setLogoSrc(preview.logoSrc)
      return
    }
    void resolvePracticeLogoSrc(supabase, storedLogoUrl).then((resolved) => {
      if (!cancelled) setLogoSrc(resolved)
    })
    return () => {
      cancelled = true
    }
  }, [preview?.logoSrc, storedLogoUrl])

  const clearSession = useCallback(() => {
    if (accessToken) clearStoredSession(accessToken)
    setSessionToken('')
    setPortalData(null)
    setIntake(null)
    setIntakeLoadFailed(false)
    setSelectedPublicIdentifier('')
  }, [accessToken])

  const loadContext = useCallback(async () => {
    if (preview) {
      setLoadingContext(false)
      return
    }
    if (!accessToken) return
    if (!contextRef.current) setLoadingContext(true)
    setError('')

    if (!isSupabaseConfigured || !supabase) {
      setContext({ access_state: 'configuration_error' })
      setLoadingContext(false)
      return
    }

    const storedSession = getStoredSession(accessToken)
    const storedPublicIdentifier = getStoredPublicIdentifier(accessToken)
    if (storedSession && storedPublicIdentifier) {
      setSessionToken(storedSession)
      setLinkPublicIdentifier(storedPublicIdentifier)
      setContext({
        access_state: 'active',
        public_identifier: storedPublicIdentifier,
        session_token: storedSession,
      })
      setLoadingContext(false)
      return
    }

    const { data, error: contextError } = await supabase.rpc('open_patient_link_with_token', {
      access_token_input: accessToken,
      user_agent_input: coarseUserAgent(),
    })

    const opened = parseJsonObject<PatientLinkContext>(data)
    if (contextError || !opened) {
      setContext({ access_state: 'temporary_error' })
      setError('Patient Link is temporarily unavailable. Please try again later.')
    } else {
      setContext(opened)
      if (opened.public_identifier) setLinkPublicIdentifier(opened.public_identifier)
      if (opened.access_state === 'active' && opened.session_token && opened.public_identifier) {
        storeSession(accessToken, opened.session_token, opened.public_identifier)
        setSessionToken(opened.session_token)
      }
    }

    setLoadingContext(false)
  }, [accessToken, preview])

  const loadPortal = useCallback(async (token = sessionToken, selected = selectedPublicIdentifierRef.current) => {
    const publicIdentifier = linkPublicIdentifier
    if (!publicIdentifier || !token || !supabase) return
    const requestId = portalRequestRef.current + 1
    portalRequestRef.current = requestId
    const keepVisible = Boolean(portalDataRef.current)
    setLoadingPortal(!keepVisible)
    setRefreshingPortal(keepVisible)
    setError('')

    const { data, error: portalError } = await supabase.rpc('get_patient_link_portal_data', {
      target_public_identifier: publicIdentifier,
      session_token_input: token,
      selected_public_identifier: selected || undefined,
    })

    const nextData = parseJsonObject<PatientLinkPortalData>(data)

    if (requestId !== portalRequestRef.current) return

    if (portalError || !nextData) {
      setError('Patient Link could not load. Ask the practice to resend your link.')
      clearSession()
      navigate(`/p/${accessToken}`, { replace: true })
    } else if (nextData.access_state !== 'active') {
      setPortalData(nextData)
      if (['expired_session', 'revoked', 'suspended', 'tenant_unavailable', 'no_active_grant', 'unavailable'].includes(nextData.access_state)) {
        clearSession()
        setError(getAccessStateMessage(nextData.access_state))
        void loadContext()
      }
    } else {
      setPortalData(nextData)
      const intakeResult = await supabase.rpc('get_patient_link_intake', {
        target_public_identifier: publicIdentifier,
        session_token_input: token,
      })
      if (requestId !== portalRequestRef.current) return
      const nextIntake = parseJsonObject<PatientLinkIntake>(intakeResult.data)
      if (nextIntake) {
        setIntake(nextIntake)
        setIntakeLoadFailed(false)
      } else if (!intakeRef.current) {
        setIntakeLoadFailed(true)
        setError('Patient Link could not load. Ask the practice to resend your link.')
      }
      const selectedStillAllowed = nextData.accessible_patients?.some((patient) => patient.public_identifier === selected)
      const nextSelected = nextData.selected_patient?.public_identifier ?? ''
      if (selected && selectedStillAllowed === false && nextSelected) {
        selectedPublicIdentifierRef.current = nextSelected
        setSelectedPublicIdentifier(nextSelected)
      } else if (!selectedPublicIdentifierRef.current && nextSelected) {
        selectedPublicIdentifierRef.current = nextSelected
        setSelectedPublicIdentifier(nextSelected)
      }
    }

    if (requestId === portalRequestRef.current) {
      setLoadingPortal(false)
      setRefreshingPortal(false)
    }
  }, [accessToken, clearSession, linkPublicIdentifier, loadContext, navigate, sessionToken])
  loadPortalRef.current = loadPortal

  useEffect(() => {
    void loadContext()
  }, [loadContext])

  useEffect(() => {
    if (preview) return
    setSessionToken(accessToken ? getStoredSession(accessToken) : '')
    setLinkPublicIdentifier(accessToken ? getStoredPublicIdentifier(accessToken) : '')
  }, [accessToken, preview])

  useEffect(() => {
    function handleStorage(event: StorageEvent) {
      if (event.key === `${patientLinkSessionPrefix}${accessToken}` && !event.newValue) {
        clearSession()
        navigate(`/p/${accessToken}`, { replace: true })
      }
    }

    window.addEventListener('storage', handleStorage)
    return () => window.removeEventListener('storage', handleStorage)
  }, [accessToken, clearSession, navigate])

  useEffect(() => {
    if (preview) return
    if (sessionToken && linkPublicIdentifier && (context?.access_state === 'active' || context?.access_state === 'verification_required')) {
      void loadPortalRef.current(sessionToken)
    }
  }, [context?.access_state, linkPublicIdentifier, preview, sessionToken])

  useEffect(() => {
    if (!portalData?.session?.expires_at || !sessionToken) return
    const delay = patientLinkSessionExpiryDelayMs(portalData.session.expires_at)
    if (delay == null) return
    const timeoutId = window.setTimeout(() => {
      clearSession()
      setError('Your Patient Link session expired. Open the link from your email again.')
      void loadContext()
    }, delay)

    return () => window.clearTimeout(timeoutId)
  }, [clearSession, loadContext, portalData?.session?.expires_at, sessionToken])

  useEffect(() => {
    if (preview) return
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' })
  }, [location.pathname, preview])

  useEffect(() => {
    if (!onboardingNotice) return
    const timer = window.setTimeout(() => setOnboardingNotice(false), 4200)
    return () => window.clearTimeout(timer)
  }, [onboardingNotice])

  async function logAccess(eventType: string, resourceType?: string, resourceId?: string) {
    if (!supabase || !sessionToken || !linkPublicIdentifier) return
    await supabase.rpc('log_patient_link_portal_access', {
      target_public_identifier: linkPublicIdentifier,
      session_token_input: sessionToken,
      event_type_input: eventType,
      resource_type_input: resourceType ?? undefined,
      resource_id_input: resourceId ?? undefined,
    })
  }

  async function handleLogout() {
    if (supabase && sessionToken) {
      await logAccess('logout')
      await supabase.rpc('revoke_patient_link_session', {
        target_session_token: sessionToken,
        revocation_reason_input: 'logout',
      })
    }
    clearSession()
    navigate(`/p/${accessToken}`, { replace: true })
  }

  function handlePatientChange(nextPublicIdentifier: string) {
    selectedPublicIdentifierRef.current = nextPublicIdentifier
    setSelectedPublicIdentifier(nextPublicIdentifier)
    setRefreshingPortal(true)
    void loadPortal(sessionToken, nextPublicIdentifier)
  }

  const sessionOpened = Boolean(preview?.portalData || (sessionToken && portalData?.access_state === 'active'))
  const patientName = sessionOpened
    ? patientLinkPatientDisplayName({
      preferred_name: intake?.patient?.preferred_name,
      first_name: intake?.patient?.first_name,
      last_name: intake?.patient?.last_name,
      display_name: portalData?.selected_patient?.display_name,
    })
    : ''
  const greetingName = sessionOpened
    ? patientLinkGreetingName({
      preferred_name: intake?.patient?.preferred_name,
      first_name: intake?.patient?.first_name,
      display_name: portalData?.selected_patient?.display_name,
    })
    : ''

  const chrome = {
    practiceName,
    logoSrc,
    theme,
    practice: portalData?.practice ?? context?.practice,
    patientName,
    greetingName,
    patientNumber: portalData?.selected_patient?.patient_number ?? '',
    sessionOpened,
    onLogout: sessionOpened ? () => void handleLogout() : undefined,
  }

  if (loadingContext) {
    return (
      <PatientLinkChrome {...chrome}>
        <PatientLinkSkeleton />
      </PatientLinkChrome>
    )
  }

  if (!context || ['invalid', 'not_found', 'expired', 'revoked', 'suspended', 'archived', 'replaced', 'unavailable'].includes(context.access_state)) {
    return (
      <PatientLinkChrome {...chrome}>
        <PatientLinkMessage title="Ask the practice to resend your link" description="This Patient Link is no longer available. Contact the practice and ask them to send a new link." />
      </PatientLinkChrome>
    )
  }

  if (context.access_state === 'configuration_error' || context.access_state === 'temporary_error') {
    return (
      <PatientLinkChrome {...chrome}>
        <PatientLinkMessage title="Patient Link unavailable" description="The portal cannot be opened right now. Please try again later or contact the practice." />
      </PatientLinkChrome>
    )
  }

  const portalActive = sessionOpened
  const needsCode = context.access_state === 'verification_required' || Boolean(context.require_code && !portalActive)
  const waitingForPortal = !preview && Boolean(sessionToken) && (!portalActive || (intake === null && !intakeLoadFailed))
  const onboardingOutstanding = patientLinkShouldRedirectToOnboarding({
    portalActive,
    intake,
    previewOnboardingOutstanding: preview ? (!previewOnboardingDone && preview.view === 'intake') : undefined,
  })
  const onboardingPath = preview ? '#onboarding' : `/p/${accessToken}`

  async function reloadAfterOnboardingStep() {
    if (!sessionToken) return
    await loadPortal(sessionToken)
  }

  function finishOnboarding() {
    setPreviewOnboardingDone(true)
    setOnboardingNotice(true)
    if (!preview) navigate(`/p/${accessToken}/overview`, { replace: true })
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' })
  }

  return (
    <PatientLinkChrome {...chrome}>
        {error && <p className="external-patient-link-alert" role="alert" aria-live="polite">{error}</p>}
        {onboardingNotice && (
          <p className="external-patient-link-toast" role="status" aria-live="polite">
            You're all set. Your details are with the practice.
          </p>
        )}

        {waitingForPortal ? (
          <PatientLinkSkeleton />
        ) : intakeLoadFailed && portalActive && !intake ? (
          <PatientLinkMessage title="Patient Link could not load" description="Ask the practice to resend your link." />
        ) : !portalActive ? (
          needsCode ? (
            <VerificationPanel
              publicIdentifier={linkPublicIdentifier}
              context={context}
              onVerified={(token) => {
                storeSession(accessToken, token, linkPublicIdentifier)
                setSessionToken(token)
                void loadPortal(token)
              }}
            />
          ) : (
            <PatientLinkSkeleton />
          )
        ) : onboardingOutstanding ? (
          <>
            {intake ? (
              <PatientLinkOnboardingFlow
                intake={intake}
                logoSrc={logoSrc}
                practiceName={practiceName}
                startStep={preview?.startStep}
                saving={intakeSaving}
                onSubmit={async ({ intake: intakePayload, forms }) => {
                  if (preview) {
                    finishOnboarding()
                    return
                  }
                  if (!supabase || !sessionToken || !linkPublicIdentifier) return
                  setIntakeSaving(true)
                  setError('')
                  if (intakePayload) {
                    const result = await supabase.rpc('submit_patient_link_intake', {
                      target_public_identifier: linkPublicIdentifier,
                      session_token_input: sessionToken,
                      intake_input: intakePayload,
                    })
                    const saved = parseJsonObject<{ ok?: boolean; error?: string }>(result.data)
                    if (result.error || !saved?.ok) {
                      setIntakeSaving(false)
                      setError(saved?.error === 'signature_required' ? 'Please sign in the signature box.' : saved?.error === 'consent_required' ? 'Please tick the consent box and type your full name.' : 'Your details could not be saved. Please try again.')
                      return
                    }
                  }
                  for (const form of forms) {
                    const result = await supabase.rpc('submit_patient_link_form', {
                      target_public_identifier: linkPublicIdentifier,
                      session_token_input: sessionToken,
                      target_form_id: form.formId,
                      answers_input: form.answers,
                    })
                    const saved = parseJsonObject<{ ok?: boolean; error?: string }>(result.data)
                    if (result.error || !saved?.ok) {
                      setIntakeSaving(false)
                      setError(saved?.error === 'required_answers' ? 'Please complete the required questions.' : 'This form could not be saved. Please try again.')
                      return
                    }
                  }
                  setIntakeSaving(false)
                  await reloadAfterOnboardingStep()
                  finishOnboarding()
                }}
              />
            ) : (
              <PatientLinkMessage title="Finishing onboarding" description="Checking whether any remaining forms still need to be completed." />
            )}
            {!preview && (
              <Routes>
                <Route path="appointments" element={<Navigate to={onboardingPath} replace />} />
                <Route path="invoices" element={<Navigate to={onboardingPath} replace />} />
                <Route path="receipts" element={<Navigate to={onboardingPath} replace />} />
                <Route path="privacy" element={<Navigate to={onboardingPath} replace />} />
                <Route path="overview" element={<Navigate to={onboardingPath} replace />} />
              </Routes>
            )}
          </>
        ) : (
          <>
            <PatientLinkNav
              preview={Boolean(preview)}
              previewView={preview?.view}
              accessToken={accessToken}
              onAppointments={() => void logAccess('appointment_viewed', 'appointment_list')}
              onInvoices={() => void logAccess('invoice_viewed', 'invoice_list')}
              onReceipts={() => void logAccess('receipt_viewed', 'receipt_list')}
            />

            {portalData?.accessible_patients && portalData.accessible_patients.length > 1 && (
              <label className="external-patient-selector">
                <span>Patient/dependent</span>
                <select value={selectedPublicIdentifier} onChange={(event) => handlePatientChange(event.target.value)}>
                  {portalData.accessible_patients.map((patient) => (
                    <option value={patient.public_identifier} key={patient.public_identifier}>{patient.display_name}</option>
                  ))}
                </select>
              </label>
            )}

            {refreshingPortal && (
              <p className="external-patient-link-inline-status" role="status" aria-live="polite">Updating this page.</p>
            )}

            {loadingPortal && !portalData ? (
              <PatientLinkSkeleton />
            ) : (
              preview?.view === 'appointments' ? <AppointmentsView appointments={portalData?.appointments ?? []} practice={portalData?.practice} />
              : preview?.view === 'invoices' ? <InvoicesView invoices={portalData?.invoices ?? []} portalData={portalData} />
              : preview?.view === 'receipts' ? <ReceiptsView receipts={portalData?.receipts ?? []} />
              : preview?.view === 'privacy' ? <PrivacyView portalData={portalData} logoSrc={logoSrc} />
              : preview ? <OverviewView portalData={portalData} preview accessToken={accessToken} logoSrc={logoSrc} />
              : (
              <Routes>
                <Route path="/" element={<Navigate to="overview" replace />} />
                <Route path="verify" element={<Navigate to={`/p/${accessToken}/overview`} replace />} />
                <Route path="overview" element={<OverviewView portalData={portalData} accessToken={accessToken} logoSrc={logoSrc} />} />
                <Route path="appointments" element={<AppointmentsView appointments={portalData?.appointments ?? []} practice={portalData?.practice} />} />
                <Route path="invoices" element={<InvoicesView invoices={portalData?.invoices ?? []} portalData={portalData} />} />
                <Route path="receipts" element={<ReceiptsView receipts={portalData?.receipts ?? []} />} />
                <Route path="privacy" element={<PrivacyView portalData={portalData} logoSrc={logoSrc} />} />
                <Route path="*" element={<Navigate to="overview" replace />} />
              </Routes>
              )
            )}
          </>
        )}
    </PatientLinkChrome>
  )
}

export type PatientLinkPreviewState = {
  context: PatientLinkContext
  portalData?: PatientLinkPortalData | null
  intake?: PatientLinkIntake | null
  sessionToken?: string
  publicIdentifier?: string
  logoSrc?: string
  view?: 'overview' | 'intake' | 'appointments' | 'invoices' | 'receipts' | 'privacy' | 'complete'
  startStep?: string
}

function PatientLinkChrome({
  children,
  practiceName,
  logoSrc,
  theme,
  practice,
  patientName,
  greetingName,
  patientNumber,
  sessionOpened,
  onLogout,
}: {
  children: ReactNode
  practiceName: string
  logoSrc: string
  theme: ReturnType<typeof resolvePatientLinkTheme>
  practice?: PracticeSummary
  patientName?: string
  greetingName?: string
  patientNumber?: string
  sessionOpened?: boolean
  onLogout?: () => void
}) {
  const location = practice?.location
  const contact = [practice?.phone || location?.phone, practice?.email || location?.email, practice?.website].filter(Boolean)
  const address = [location?.address_line_1, location?.suburb, location?.city, location?.postal_code].filter(Boolean).join(', ')
  const showPatientName = Boolean(sessionOpened && patientName)

  return (
    <main
      className={`external-patient-link-page${theme.accentInk === '#1a1a1a' ? ' is-accent-light' : ''}`}
      style={patientLinkThemeStyle(theme) as CSSProperties}
    >
      <section className="external-patient-link-shell">
        <header className="external-patient-link-header">
          <div className="external-patient-link-brand">
            <div className="external-patient-link-logo">
              {logoSrc ? <img src={logoSrc} alt="" /> : <div className="external-patient-link-logo-fallback">{practiceName.slice(0, 1)}</div>}
            </div>
            <span>{practiceName}</span>
          </div>
          {showPatientName ? (
            <>
              <h1>Hi {greetingName || patientName}</h1>
              {patientNumber ? <p className="external-patient-link-patient-number">{patientNumber}</p> : null}
            </>
          ) : (
            <h1>{practiceName}</h1>
          )}
        </header>
        {children}
        <footer className="external-patient-link-footer">
          <div>
            <strong>{practiceName}</strong>
            {address && <p>{address}</p>}
            {contact.length > 0 && <p>{contact.join(' · ')}</p>}
            <p className="external-patient-link-footer-note">You can view your appointments, invoices and receipts here. Contact the practice if something needs updating.</p>
          </div>
          <div className="external-patient-link-footer-actions">
            {sessionOpened && onLogout && (
              <button type="button" className="external-patient-link-logout-link" onClick={onLogout}>Log out</button>
            )}
            <a href="https://allidesk.co.za" target="_blank" rel="noreferrer">Powered by AlliDesk</a>
          </div>
        </footer>
      </section>
    </main>
  )
}

function PatientLinkMessage({ title, description }: { title: string; description: string }) {
  return (
    <Card className="external-patient-link-card external-patient-link-verification">
      <h2>{title}</h2>
      <p>{description}</p>
    </Card>
  )
}

function PatientLinkSkeleton() {
  return (
    <div className="external-patient-link-home" aria-busy="true" aria-live="polite">
      <Card className="external-patient-link-card external-patient-link-skeleton">
        <h2>Loading your page</h2>
        <p>Please wait a moment.</p>
      </Card>
      <Card className="external-patient-link-card external-patient-link-skeleton">
        <h2>Appointments</h2>
        <p>Checking the latest details from the practice.</p>
      </Card>
      <Card className="external-patient-link-card external-patient-link-skeleton">
        <h2>Account</h2>
        <p>Invoices and receipts will appear here.</p>
      </Card>
    </div>
  )
}

function VerificationPanel({ publicIdentifier, context, onVerified }: { publicIdentifier: string; context: PatientLinkContext; onVerified: (token: string) => void }) {
  const [challengeId, setChallengeId] = useState('')
  const [verificationCode, setVerificationCode] = useState('')
  const [status, setStatus] = useState<VerificationStatus>('idle')
  const [message, setMessage] = useState('')
  const [expiresAt, setExpiresAt] = useState('')

  async function requestChallenge() {
    if (!supabase || status === 'requesting' || status === 'verifying') return
    setStatus('requesting')
    setMessage('')
    setChallengeId('')
    setVerificationCode('')

    const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim()
    const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim()
    if (!supabaseUrl || !supabaseAnonKey) {
      setStatus('error')
      setMessage('Patient Link is not configured. Please contact the practice.')
      return
    }

    let response: PublicVerificationResponse | null = null
    let httpStatus = 0
    try {
      const result = await fetch(`${supabaseUrl.replace(/\/$/, '')}/functions/v1/patient-link-verification`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: supabaseAnonKey,
          Authorization: `Bearer ${supabaseAnonKey}`,
        },
        body: JSON.stringify({
          public_identifier: publicIdentifier,
          delivery_method: 'email',
        }),
      })
      httpStatus = result.status
      response = parseJsonObject<PublicVerificationResponse>(await result.json().catch(() => null) as Json)
    } catch {
      setStatus('error')
      setMessage('The verification code could not be sent. Please try again later or contact the practice.')
      return
    }

    if (httpStatus === 429 || response?.rate_limited) {
      const waitSeconds = response?.retry_after_seconds ?? 60
      setStatus('error')
      setMessage(waitSeconds >= 3600
        ? 'Too many verification codes were requested. Please wait up to an hour before trying again.'
        : `Please wait ${waitSeconds} seconds before requesting another verification code.`)
      return
    }

    if (httpStatus >= 400 || !response?.requested) {
      setStatus('error')
      setMessage('The verification code could not be sent. Please try again later or contact the practice.')
      return
    }

    setChallengeId(response.challenge_id ?? '')
    setExpiresAt(response.expires_at ?? '')
    setStatus('requested')
    setMessage('If access is available, a verification code has been sent to the email address on file. Check that inbox, including spam, then enter the code below.')
  }

  async function submitVerification(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase || !challengeId || !verificationCode.trim() || status === 'verifying') return

    setStatus('verifying')
    setMessage('')

    const { data, error } = await supabase.rpc('verify_patient_link', {
      target_challenge_id: challengeId,
      verification_code_input: verificationCode.trim(),
    })

    if (error || !data?.[0]?.verified) {
      setStatus('error')
      setMessage(genericVerificationError)
      setVerificationCode('')
      return
    }

    const token = createRandomToken()
    const sessionResult = await supabase.rpc('create_patient_link_session', {
      target_challenge_id: challengeId,
      session_token_input: token,
      ip_address_input: null,
      user_agent_input: window.navigator.userAgent,
      expires_in_minutes: 60,
    })

    if (sessionResult.error || !sessionResult.data?.[0]?.session_id) {
      setStatus('error')
      setMessage('Verification succeeded, but the secure session could not be created. Please request a new code.')
      setVerificationCode('')
      setChallengeId('')
      return
    }

    setVerificationCode('')
    onVerified(token)
  }

  return (
    <Card className="external-patient-link-card external-patient-link-verification">
      <h2>Check your email</h2>
      <p>
        The practice asks for a short code before showing your details.
      </p>

      <div className="external-patient-link-methods">
        <label>
          <span>Delivery method</span>
          <select value="email" disabled>
            <option value="email">Email</option>
          </select>
        </label>
        <Button type="button" onClick={() => void requestChallenge()} disabled={status === 'requesting' || status === 'verifying'}>
          {status === 'requesting' ? 'Sending...' : 'Email me a code'}
        </Button>
      </div>

      <form onSubmit={submitVerification} className="external-patient-link-verify-form">
        <label>
          <span>Verification code</span>
          <input value={verificationCode} onChange={(event) => setVerificationCode(event.target.value)} autoComplete="one-time-code" inputMode="numeric" />
        </label>
        <Button type="submit" disabled={!challengeId || status === 'verifying'}>
          {status === 'verifying' ? 'Verifying...' : 'Continue'}
        </Button>
      </form>

      {message && <p className="external-patient-link-muted" aria-live="polite">{message}</p>}
      {expiresAt && <p className="external-patient-link-muted">Code expires {formatDateTimeRange(expiresAt)}.</p>}
    </Card>
  )
}

function PatientLinkNav({
  preview,
  previewView,
  accessToken,
  onAppointments,
  onInvoices,
  onReceipts,
}: {
  preview: boolean
  previewView?: PatientLinkPreviewState['view']
  accessToken?: string
  onAppointments: () => void
  onInvoices: () => void
  onReceipts: () => void
}) {
  const items = [
    { id: 'overview', label: 'Home', href: preview ? '/patient-link-preview' : `/p/${accessToken}/overview` },
    { id: 'appointments', label: 'Appointments', href: preview ? '/patient-link-preview?state=appointments' : `/p/${accessToken}/appointments`, onClick: onAppointments },
    { id: 'invoices', label: 'Invoices', href: preview ? '/patient-link-preview?state=invoices' : `/p/${accessToken}/invoices`, onClick: onInvoices },
    { id: 'receipts', label: 'Receipts', href: preview ? '/patient-link-preview?state=receipts' : `/p/${accessToken}/receipts`, onClick: onReceipts },
    { id: 'privacy', label: 'Privacy', href: preview ? '/patient-link-preview?state=privacy' : `/p/${accessToken}/privacy` },
  ]

  const linkClass = (id: string, isActive: boolean) => {
    const previewActive = preview && ((previewView === 'complete' ? 'overview' : previewView) ?? 'overview') === id
    return (!preview && isActive) || previewActive ? 'active' : undefined
  }

  return (
    <>
      <nav className="external-patient-link-nav" aria-label="Your pages">
        {items.map((item) => (
          preview ? (
            <a key={item.id} href={item.href} className={linkClass(item.id, false)} onClick={'onClick' in item ? item.onClick : undefined}>{item.label}</a>
          ) : (
            <NavLink key={item.id} to={item.href} className={({ isActive }) => linkClass(item.id, isActive)} onClick={'onClick' in item ? item.onClick : undefined}>{item.label}</NavLink>
          )
        ))}
      </nav>
      <nav className="external-patient-link-tabbar" aria-label="Your pages">
        {items.map((item) => (
          preview ? (
            <a key={item.id} href={item.href} className={linkClass(item.id, false)} onClick={'onClick' in item ? item.onClick : undefined}>{item.label}</a>
          ) : (
            <NavLink key={item.id} to={item.href} className={({ isActive }) => linkClass(item.id, isActive)} onClick={'onClick' in item ? item.onClick : undefined}>{item.label}</NavLink>
          )
        ))}
      </nav>
    </>
  )
}

function OverviewView({ portalData, preview, accessToken, logoSrc }: { portalData: PatientLinkPortalData | null; preview?: boolean; accessToken?: string; logoSrc?: string }) {
  const nextAppointment = portalData?.overview?.next_appointment
  const balance = portalData?.overview?.outstanding_balance ?? 0
  const invoicesHref = preview ? '/patient-link-preview?state=invoices' : `/p/${accessToken}/invoices`
  return (
    <div className="external-patient-link-home">
      <Card className="external-patient-link-card">
        <h2>Your next appointment</h2>
        {nextAppointment ? <AppointmentContent appointment={nextAppointment} /> : (
          <p>No upcoming appointments. Contact the practice to book.</p>
        )}
      </Card>
      <Card className="external-patient-link-card">
        <h2>Balance</h2>
        <p className="external-patient-link-balance">{formatMoney(balance)}</p>
        {balance > 0 ? (
          <>
            <p>This is the amount still due.</p>
            <a className="ui-button ui-button-primary" href={invoicesHref}>View invoices</a>
          </>
        ) : (
          <p>You're all paid up.</p>
        )}
      </Card>
      <Card className="external-patient-link-card">
        <h2>Contact the practice</h2>
        <PracticeContactCard practice={portalData?.practice} logoSrc={logoSrc} />
      </Card>
    </div>
  )
}

function AppointmentsView({ appointments, practice }: { appointments: AppointmentSummary[]; practice?: PracticeSummary }) {
  if (appointments.length === 0) {
    return (
      <Card className="external-patient-link-card">
        <h2>Appointments</h2>
        <p>No upcoming appointments. Contact the practice to book.</p>
        <PracticeContactLinks practice={practice} />
      </Card>
    )
  }

  return (
    <div className="external-patient-link-list">
      <h2 className="external-patient-link-page-title">Appointments</h2>
      {appointments.map((appointment) => (
        <Card className="external-patient-link-card" key={appointment.id ?? `${appointment.start_at}-${appointment.title}`}>
          <AppointmentContent appointment={appointment} />
        </Card>
      ))}
    </div>
  )
}

function AppointmentContent({ appointment }: { appointment: AppointmentSummary }) {
  const title = appointment.title || appointment.patient_facing_title || friendlyLabel(appointment.appointment_type) || 'Appointment'
  const when = formatDateTimeRange(appointment.start_at ?? appointment.date, appointment.end_at)
  const details = [appointment.therapist_name, appointment.location_name, friendlyLabel(appointment.mode)].filter(Boolean)
  return (
    <>
      <h3>{title}</h3>
      {when && <p className="external-patient-link-when">{when}</p>}
      {details.length > 0 && <p>{details.join(' · ')}</p>}
      {friendlyLabel(appointment.status) && <span className="external-patient-link-chip">{friendlyLabel(appointment.status)}</span>}
      {(appointment.notes || appointment.patient_facing_notes) && <p>{appointment.notes || appointment.patient_facing_notes}</p>}
    </>
  )
}

function invoicePdfInput(invoice: InvoiceSummary, portalData: PatientLinkPortalData | null) {
  return {
    invoice: {
      invoice_number: invoice.invoice_number ?? null,
      invoice_date: invoice.invoice_date || invoice.issued_at || new Date().toISOString(),
      due_date: invoice.due_date ?? null,
      invoice_status: invoice.invoice_status || 'issued',
      payment_status: invoice.payment_status || 'unpaid',
      currency_code: invoice.currency_code || 'ZAR',
      subtotal_amount: invoice.subtotal_amount ?? invoice.total_amount ?? 0,
      tax_total: invoice.tax_total ?? 0,
      total_amount: invoice.total_amount ?? 0,
      amount_paid: invoice.amount_paid ?? 0,
      balance_due: invoice.balance_due ?? 0,
    },
    issuer: invoice.issuer ?? {
      practice_trading_name: portalData?.practice?.display_name ?? null,
      practice_legal_name: portalData?.practice?.legal_name ?? null,
      practice_email: portalData?.practice?.email ?? null,
      practice_phone: portalData?.practice?.phone ?? null,
      practice_website: portalData?.practice?.website ?? null,
      practice_registration_number: null,
      practice_vat_number: null,
      practice_address: portalData?.practice?.location ?? null,
      location_name: portalData?.practice?.location?.name ?? null,
      location_address: portalData?.practice?.location ?? null,
      therapist_name: null,
      therapist_practice_number: null,
      bank_account_holder: null,
      bank_name: null,
      bank_account_number: null,
      bank_branch_code: null,
      bank_account_type: null,
      invoice_footer: null,
      payment_instructions: null,
      branding: portalData?.branding ?? null,
      snapshot: null,
    },
    party: invoice.party ?? {
      responsible_party_name: null,
      patient_full_name: capitalizeDisplayName(portalData?.selected_patient?.display_name) || 'Patient',
      billing_email: null,
      billing_phone: null,
      billing_address: null,
      patient_number: portalData?.selected_patient?.patient_number ?? null,
      patient_date_of_birth: null,
      patient_icd10_code: null,
    },
    lines: (invoice.lines ?? []).map((line) => ({
      procedure_name: line.procedure_name || line.description || 'Visit',
      procedure_code: line.procedure_code ?? null,
      description: line.description ?? null,
      service_date: line.service_date ?? null,
      quantity: line.quantity ?? 1,
      unit_price: line.unit_price ?? line.line_total ?? 0,
      tax_amount: line.tax_amount ?? 0,
      line_total: line.line_total ?? 0,
      line_type: line.line_type ?? 'session_procedure',
      currency_code: line.currency_code || invoice.currency_code || 'ZAR',
      icd10_code: line.icd10_code ?? null,
    })),
  }
}

function InvoicesView({ invoices, portalData }: { invoices: InvoiceSummary[]; portalData: PatientLinkPortalData | null }) {
  if (invoices.length === 0) {
    return (
      <Card className="external-patient-link-card">
        <h2>Invoices</h2>
        <p>You have no invoices to view right now.</p>
      </Card>
    )
  }

  return (
    <div className="external-patient-link-list">
      <h2 className="external-patient-link-page-title">Invoices</h2>
      {invoices.map((invoice, invoiceIndex) => (
        <Card className="external-patient-link-card" key={`${invoice.invoice_number ?? 'invoice'}-${invoice.invoice_date ?? invoice.issued_at ?? invoiceIndex}`}>
          <div className="external-patient-link-row">
            <div>
              <h3>{invoice.invoice_number ?? 'Invoice'}</h3>
              <p>{[formatDate(invoice.invoice_date ?? invoice.issued_at), invoice.due_date ? `Due ${formatDate(invoice.due_date)}` : ''].filter(Boolean).join(' · ')}</p>
            </div>
            <div>
              {friendlyLabel(invoice.payment_status ?? invoice.invoice_status) && (
                <span className={`external-patient-link-chip${invoice.payment_status === 'paid' ? ' is-paid' : ''}`}>{friendlyLabel(invoice.payment_status ?? invoice.invoice_status)}</span>
              )}
              <strong>{formatMoney(invoice.balance_due ?? invoice.total_amount ?? 0, invoice.currency_code)}</strong>
            </div>
          </div>
          {(invoice.lines ?? []).length > 0 && (
            <div className="external-patient-link-lines">
              {(invoice.lines ?? []).map((line, index) => (
                <div key={`${line.procedure_code}-${index}`}>
                  <span>
                    {line.procedure_name || line.description || 'Visit'}
                    {formatInvoiceLineCode(line.icd10_code, line.procedure_code) ? ` · ${formatInvoiceLineCode(line.icd10_code, line.procedure_code)}` : ''}
                  </span>
                  <strong>{formatMoney(line.line_total ?? 0, line.currency_code ?? invoice.currency_code)}</strong>
                </div>
              ))}
            </div>
          )}
          {invoice.party?.patient_date_of_birth && <p>Patient DOB: {formatDate(invoice.party.patient_date_of_birth)}</p>}
          {medicalAidFromContext(invoice.party?.medical_aid_context) && (
            <p>
              Medical aid: {[
                medicalAidFromContext(invoice.party?.medical_aid_context)?.schemeAndPlan,
                medicalAidFromContext(invoice.party?.medical_aid_context)?.membershipNumber,
              ].filter(Boolean).join(' · ')}
            </p>
          )}
          <div className="external-patient-link-totals">
            <span>Total {formatMoney(invoice.total_amount ?? 0, invoice.currency_code)}</span>
            <span>Outstanding {formatMoney(invoice.balance_due ?? invoice.total_amount ?? 0, invoice.currency_code)}</span>
          </div>
          <button type="button" className="ui-button ui-button-primary" onClick={() => downloadInvoicePdf(invoice, portalData)}>Download PDF</button>
        </Card>
      ))}
    </div>
  )
}

function ReceiptsView({ receipts }: { receipts: ReceiptSummary[] }) {
  if (receipts.length === 0) {
    return (
      <Card className="external-patient-link-card">
        <h2>Receipts</h2>
        <p>Receipts will appear here after the practice records a payment.</p>
      </Card>
    )
  }

  return (
    <div className="external-patient-link-list">
      <h2 className="external-patient-link-page-title">Receipts</h2>
      {receipts.map((receipt, receiptIndex) => (
        <Card className="external-patient-link-card" key={`${receipt.receipt_number ?? 'receipt'}-${receipt.receipt_date ?? receipt.issued_at ?? receiptIndex}`}>
          <div className="external-patient-link-row">
            <div>
              <h3>{receipt.receipt_number ?? 'Receipt'}</h3>
              <p>{formatDate(receipt.receipt_date ?? receipt.issued_at)}</p>
            </div>
            <div>
              {friendlyLabel(receipt.receipt_status ?? 'issued') && <span className="external-patient-link-chip is-paid">{friendlyLabel(receipt.receipt_status ?? 'issued')}</span>}
              <strong>{formatMoney(receipt.payment_amount ?? 0, receipt.currency_code)}</strong>
            </div>
          </div>
          {(receipt.payment_method || receipt.payment_reference) && (
            <p>{[friendlyLabel(receipt.payment_method), receipt.payment_reference].filter(Boolean).join(' · ')}</p>
          )}
        </Card>
      ))}
    </div>
  )
}

function PrivacyView({ portalData, logoSrc }: { portalData: PatientLinkPortalData | null; logoSrc?: string }) {
  const consents = portalData?.consents ?? []
  return (
    <div className="external-patient-link-home">
      <Card className="external-patient-link-card">
        <h2>Your privacy</h2>
        <p>This page shows the appointments, invoices and receipts the practice has chosen to share with you. If you want access changed or closed, contact the practice.</p>
      </Card>
      <Card className="external-patient-link-card">
        <h2>Contact the practice</h2>
        <PracticeContactCard practice={portalData?.practice} logoSrc={logoSrc} />
      </Card>
      <Card className="external-patient-link-card">
        <h2>Consent</h2>
        {consents.length === 0 ? (
          <p>No consent record is showing here yet.</p>
        ) : (
          <div className="external-patient-link-lines">
            {consents.map((consent, index) => (
              <div key={`${consent.consent_type}-${index}`}>
                <span>{friendlyLabel(consent.consent_type) || 'Consent'}</span>
                <strong>{friendlyLabel(consent.consent_status) || 'Recorded'}</strong>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  )
}

function PracticeContactCard({ practice, logoSrc }: { practice?: PracticeSummary; logoSrc?: string }) {
  const location = practice?.location
  const practiceName = practice?.display_name?.trim() || 'Your practice'
  const address = [location?.address_line_1, location?.address_line_2, location?.suburb, location?.city, location?.postal_code].filter(Boolean).join(', ')
  const phone = (practice?.phone || location?.phone || '').trim()
  const email = (practice?.email || location?.email || '').trim()
  const website = (practice?.website || '').trim()
  const websiteHref = website ? (/^https?:\/\//i.test(website) ? website : `https://${website}`) : ''
  const mapHref = address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}` : ''

  return (
    <div className="external-patient-link-signature">
      <div className="external-patient-link-signature-brand">
        {logoSrc ? (
          <img className="external-patient-link-signature-logo" src={logoSrc} alt="" />
        ) : (
          <div className="external-patient-link-signature-logo is-fallback" aria-hidden="true">{practiceName.slice(0, 1)}</div>
        )}
        <strong className="external-patient-link-signature-name">{practiceName}</strong>
      </div>
      <hr className="external-patient-link-signature-divider" />
      <div className="external-patient-link-signature-rows">
        {address && (
          <a className="external-patient-link-signature-row" href={mapHref} target="_blank" rel="noreferrer" aria-label={`Open map for ${address}`}>
            <ContactIcon name="pin" />
            <span>{address}</span>
          </a>
        )}
        {phone && (
          <a className="external-patient-link-signature-row" href={`tel:${phone.replace(/\s+/g, '')}`} aria-label={`Call ${phone}`}>
            <ContactIcon name="phone" />
            <span>{phone}</span>
          </a>
        )}
        {email && (
          <a className="external-patient-link-signature-row" href={`mailto:${email}`} aria-label={`Email ${email}`}>
            <ContactIcon name="email" />
            <span>{email}</span>
          </a>
        )}
        {website && (
          <a className="external-patient-link-signature-row" href={websiteHref} target="_blank" rel="noreferrer" aria-label={`Open website ${website}`}>
            <ContactIcon name="globe" />
            <span>{website}</span>
          </a>
        )}
      </div>
    </div>
  )
}

function ContactIcon({ name }: { name: 'pin' | 'phone' | 'email' | 'globe' }) {
  const paths = {
    pin: (
      <>
        <path d="M12 21s7-5.4 7-11a7 7 0 1 0-14 0c0 5.6 7 11 7 11z" />
        <circle cx="12" cy="10" r="2.4" />
      </>
    ),
    phone: <path d="M7.2 3.8h2.3l1.2 3.1-1.6 1.1a12.4 12.4 0 0 0 5.9 5.9l1.1-1.6 3.1 1.2v2.3c0 .8-.6 1.5-1.4 1.6A15.6 15.6 0 0 1 3.6 5.2c.1-.8.8-1.4 1.6-1.4z" />,
    email: (
      <>
        <rect x="3.5" y="5.5" width="17" height="13" rx="2" />
        <path d="m4.2 7.2 7.8 6 7.8-6" />
      </>
    ),
    globe: (
      <>
        <circle cx="12" cy="12" r="8.2" />
        <path d="M3.8 12h16.4M12 3.8c2.4 2.6 3.6 5.4 3.6 8.2s-1.2 5.6-3.6 8.2c-2.4-2.6-3.6-5.4-3.6-8.2s1.2-5.6 3.6-8.2z" />
      </>
    ),
  }
  return (
    <svg className="external-patient-link-contact-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      {paths[name]}
    </svg>
  )
}

function PracticeContactLinks({ practice }: { practice?: PracticeSummary }) {
  const phone = practice?.phone || practice?.location?.phone
  const email = practice?.email || practice?.location?.email
  const location = practice?.location
  const address = [location?.address_line_1, location?.suburb, location?.city, location?.postal_code].filter(Boolean).join(', ')
  const mapHref = address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}` : ''
  if (!phone && !email && !mapHref) return null
  return (
    <div className="external-patient-link-contact-links">
      {phone && <a href={`tel:${phone.replace(/\s+/g, '')}`}>Call {phone}</a>}
      {email && <a href={`mailto:${email}`}>Email {email}</a>}
      {mapHref && <a href={mapHref} target="_blank" rel="noreferrer">Open map</a>}
    </div>
  )
}

function downloadInvoicePdf(invoice: InvoiceSummary, portalData: PatientLinkPortalData | null) {
  const invoiceName = invoice.invoice_number || 'invoice'
  const file = buildFinancialPdfFile(buildInvoicePdfDefinition(invoicePdfInput(invoice, portalData)), safePdfFilename(`invoice-${invoiceName}`))
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = file.name
  link.click()
  URL.revokeObjectURL(url)
}

function friendlyLabel(value?: string | null) {
  if (!value) return ''
  const cleaned = value.replaceAll('_', ' ').trim()
  if (!cleaned || cleaned.toLowerCase() === 'unspecified' || cleaned.toLowerCase() === 'unknown') return ''
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1)
}

function getAccessStateMessage(accessState: string) {
  switch (accessState) {
    case 'expired_session':
      return 'Your secure Patient Link session expired. Please verify access again.'
    case 'no_active_grant':
      return 'This Patient Link access is not active. Please contact the practice.'
    case 'tenant_unavailable':
      return 'The practice workspace is temporarily unavailable. Please contact the practice.'
    case 'suspended':
      return 'This Patient Link is suspended. Please contact the practice.'
    case 'revoked':
      return 'This Patient Link has been revoked. Please contact the practice.'
    case 'unavailable':
      return 'This patient record is not available through Patient Link. Please contact the practice.'
    default:
      return 'Please verify access again to continue securely.'
  }
}

function formatDate(value?: string | null) {
  if (!value) return ''
  return new Intl.DateTimeFormat('en-ZA', { dateStyle: 'medium' }).format(new Date(value))
}

function formatDateTimeRange(start?: string | null, end?: string | null) {
  if (!start) return ''
  const startDate = new Date(start)
  const startText = new Intl.DateTimeFormat('en-ZA', { dateStyle: 'medium', timeStyle: 'short' }).format(startDate)
  if (!end) return startText
  const endText = new Intl.DateTimeFormat('en-ZA', { timeStyle: 'short' }).format(new Date(end))
  return `${startText} – ${endText}`
}

function formatMoney(value: number, currency?: string | null) {
  return new Intl.NumberFormat('en-ZA', { style: 'currency', currency: currency || 'ZAR' }).format(value)
}

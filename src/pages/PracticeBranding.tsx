import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useAuth } from '../auth/AuthContext'
import { useAuthorization } from '../auth/permissions'
import { EditableField } from '../components/EditableField'
import { EditSaveControls } from '../components/EditSaveControls'
import { EyeIcon } from '../components/icons'
import { CloseButton } from '../components/CloseButton'
import { ErrorState, LoadingState } from '../components/UiState'
import { FileUploadField } from '../components/FileUploadField'
import { Button, Card } from '../components/ui'
import { showErrorNotice, showSuccessNotice } from '../lib/appNotice'
import { isSupabaseConfigured, supabase } from '../lib/supabase'
import { extractBrandPalette, type LogoAnalysis } from '../lib/logoBrandPalette'
import { formatFileSize, isHttpLogoUrl, resolvePracticeLogoSrc, uploadDocumentFile } from '../lib/storageDocuments'
import type { Database, Json } from '../lib/database.types'

type PracticeBrandingRow = Database['public']['Tables']['practice_branding']['Row']
type PracticeBrandingInsert = Database['public']['Tables']['practice_branding']['Insert']
type PracticeBrandingUpdate = Database['public']['Tables']['practice_branding']['Update']
type PracticeLocationRow = Database['public']['Tables']['practice_locations']['Row']
type BankAccountRow = Database['public']['Tables']['bank_accounts']['Row']
type BrandPreviewType = 'invoice' | 'email' | 'report'

type PracticeBrandingFormState = {
  patient_facing_display_name: string
  logo_url: string
  primary_colour: string
  secondary_colour: string
  accent_colour: string
  invoice_logo_position: string
  statement_logo_position: string
  document_branding_enabled: boolean
  patient_link_branding_enabled: boolean
  communication_branding_enabled: boolean
  metadata_notes: string
}

const emptyBrandingForm: PracticeBrandingFormState = {
  patient_facing_display_name: '',
  logo_url: '',
  primary_colour: '#281878',
  secondary_colour: '#FCEFE8',
  accent_colour: '#FC844C',
  invoice_logo_position: 'top_left',
  statement_logo_position: 'top_left',
  document_branding_enabled: true,
  patient_link_branding_enabled: true,
  communication_branding_enabled: true,
  metadata_notes: '',
}

const FIXED_LOGO_POSITION = 'top_left'

function isJsonObject(value: Json): value is { [key: string]: Json | undefined } {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function emptyToNull(value: string) {
  const trimmedValue = value.trim()
  return trimmedValue.length > 0 ? trimmedValue : null
}

function formatLocationAddress(location: PracticeLocationRow | null) {
  if (!location) return ''
  return [
    location.address_line_1,
    location.address_line_2,
    location.suburb,
    location.city,
    location.province,
    location.postal_code,
    location.country,
  ].filter(Boolean).join(', ')
}

function formFromBranding(branding: PracticeBrandingRow | null): PracticeBrandingFormState {
  if (!branding) return emptyBrandingForm

  const metadata = isJsonObject(branding.metadata) ? branding.metadata : {}

  return {
    patient_facing_display_name: branding.patient_facing_display_name ?? '',
    logo_url: branding.logo_url ?? '',
    primary_colour: branding.primary_colour ?? emptyBrandingForm.primary_colour,
    secondary_colour: branding.secondary_colour ?? emptyBrandingForm.secondary_colour,
    accent_colour: branding.accent_colour ?? emptyBrandingForm.accent_colour,
    invoice_logo_position: FIXED_LOGO_POSITION,
    statement_logo_position: FIXED_LOGO_POSITION,
    document_branding_enabled: branding.document_branding_enabled,
    patient_link_branding_enabled: branding.patient_link_branding_enabled,
    communication_branding_enabled: branding.communication_branding_enabled,
    metadata_notes: typeof metadata.notes === 'string' ? metadata.notes : '',
  }
}

function toBrandingPayload(formState: PracticeBrandingFormState, existingBranding: PracticeBrandingRow | null): Omit<PracticeBrandingInsert, 'tenant_id'> {
  const existingMetadata = existingBranding && isJsonObject(existingBranding.metadata) ? existingBranding.metadata : {}

  return {
    patient_facing_display_name: emptyToNull(formState.patient_facing_display_name),
    logo_url: emptyToNull(formState.logo_url),
    primary_colour: emptyToNull(formState.primary_colour),
    secondary_colour: emptyToNull(formState.secondary_colour),
    accent_colour: emptyToNull(formState.accent_colour),
    invoice_logo_position: FIXED_LOGO_POSITION,
    statement_logo_position: FIXED_LOGO_POSITION,
    document_branding_enabled: formState.document_branding_enabled,
    patient_link_branding_enabled: formState.patient_link_branding_enabled,
    communication_branding_enabled: formState.communication_branding_enabled,
    metadata: {
      ...existingMetadata,
      notes: formState.metadata_notes.trim(),
    },
  }
}

export function PracticeBrandingPage() {
  const { activeTenant } = useAuth()
  const authorization = useAuthorization()
  const canEditBranding = authorization.hasPermission('tenant.practice.configure')
  const [branding, setBranding] = useState<PracticeBrandingRow | null>(null)
  const [formState, setFormState] = useState<PracticeBrandingFormState>(emptyBrandingForm)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [extractingPalette, setExtractingPalette] = useState(false)
  const [isEditing, setIsEditing] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [logoFile, setLogoFile] = useState<File | null>(null)
  const [logoPreviewUrl, setLogoPreviewUrl] = useState('')
  const [logoAnalysis, setLogoAnalysis] = useState<LogoAnalysis | null>(null)
  const [coloursPickedFromLogo, setColoursPickedFromLogo] = useState(false)
  const [practiceDisplayName, setPracticeDisplayName] = useState('')
  const [mainLocation, setMainLocation] = useState<PracticeLocationRow | null>(null)
  const [invoiceBankAccount, setInvoiceBankAccount] = useState<BankAccountRow | null>(null)

  const hasExistingBranding = Boolean(branding?.id)
  const showEditableFields = !hasExistingBranding || isEditing
  const isReadOnly = !canEditBranding || saving || extractingPalette || (hasExistingBranding && !isEditing)

  const previewDisplayName = useMemo(
    () => practiceDisplayName || activeTenant?.practice_name || 'Practice display name',
    [activeTenant?.practice_name, practiceDisplayName],
  )

  useEffect(() => {
    if (logoFile) {
      const objectUrl = URL.createObjectURL(logoFile)
      setLogoPreviewUrl(objectUrl)
      return () => URL.revokeObjectURL(objectUrl)
    }

    const logoPath = formState.logo_url.trim()
    if (!logoPath) {
      setLogoPreviewUrl('')
      return
    }

    if (isHttpLogoUrl(logoPath)) {
      setLogoPreviewUrl(logoPath)
      return
    }

    if (!supabase) return

    let isMounted = true
    void resolvePracticeLogoSrc(supabase, logoPath).then((signedUrl) => {
      if (isMounted) setLogoPreviewUrl(signedUrl)
    })

    return () => {
      isMounted = false
    }
  }, [formState.logo_url, logoFile])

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
    const tenantPracticeName = activeTenant.practice_name

    async function loadBranding() {
      setLoading(true)
      setLoadError('')

      const [brandingResult, profileResult, mainLocationResult, billingSettingsResult, bankAccountsResult] = await Promise.all([
        supabaseClient
          .from('practice_branding')
          .select(`
            id,
            tenant_id,
            practice_profile_id,
            logo_url,
            primary_colour,
            secondary_colour,
            accent_colour,
            invoice_logo_position,
            statement_logo_position,
            patient_facing_display_name,
            document_branding_enabled,
            patient_link_branding_enabled,
            communication_branding_enabled,
            metadata,
            created_at,
            updated_at,
            deleted_at
          `)
          .eq('tenant_id', tenantId)
          .is('deleted_at', null)
          .maybeSingle(),
        supabaseClient
          .from('practice_profiles')
          .select('legal_name, trading_name')
          .eq('tenant_id', tenantId)
          .is('deleted_at', null)
          .maybeSingle(),
        supabaseClient
          .from('practice_locations')
          .select('*')
          .eq('tenant_id', tenantId)
          .eq('is_main_location', true)
          .eq('is_active', true)
          .is('deleted_at', null)
          .maybeSingle(),
        supabaseClient
          .from('billing_settings')
          .select('default_bank_account_id')
          .eq('tenant_id', tenantId)
          .is('deleted_at', null)
          .maybeSingle(),
        supabaseClient
          .from('bank_accounts')
          .select('*')
          .eq('tenant_id', tenantId)
          .eq('owner_type', 'tenant')
          .is('owner_id', null)
          .eq('is_active', true)
          .is('deleted_at', null)
          .order('is_default', { ascending: false })
          .order('created_at', { ascending: true }),
      ])

      if (!isMounted) return

      if (brandingResult.error || profileResult.error || mainLocationResult.error || billingSettingsResult.error || bankAccountsResult.error) {
        setLoadError(brandingResult.error?.message ?? profileResult.error?.message ?? mainLocationResult.error?.message ?? billingSettingsResult.error?.message ?? bankAccountsResult.error?.message ?? 'Branding configuration could not be loaded.')
        setBranding(null)
        setFormState(emptyBrandingForm)
        setLoading(false)
        return
      }

      const nextBranding = brandingResult.data as PracticeBrandingRow | null
      const availableBankAccounts = (bankAccountsResult.data ?? []) as BankAccountRow[]
      const stipulatedBankAccountId = billingSettingsResult.data?.default_bank_account_id
      const resolvedInvoiceBankAccount = availableBankAccounts.find((account) => account.id === stipulatedBankAccountId)
        ?? availableBankAccounts.find((account) => account.is_default)
        ?? null
      const resolvedPracticeName = profileResult.data?.trading_name?.trim()
        || profileResult.data?.legal_name?.trim()
        || tenantPracticeName
      setBranding(nextBranding)
      setMainLocation(mainLocationResult.data as PracticeLocationRow | null)
      setInvoiceBankAccount(resolvedInvoiceBankAccount)
      setPracticeDisplayName(resolvedPracticeName)
      setFormState({ ...formFromBranding(nextBranding), patient_facing_display_name: resolvedPracticeName })
      setIsEditing(!nextBranding)
      setLoading(false)
    }

    loadBranding()

    return () => {
      isMounted = false
    }
  }, [activeTenant?.id])

  const updateField = <Field extends keyof PracticeBrandingFormState>(field: Field, value: PracticeBrandingFormState[Field]) => {
    setFormState((currentFormState) => ({ ...currentFormState, [field]: value }))
    if (field === 'primary_colour' || field === 'secondary_colour' || field === 'accent_colour') {
      setColoursPickedFromLogo(false)
    }
  }

  const selectLogoFile = async (file: File | null) => {
    setLogoFile(file)
    setLogoAnalysis(null)
    setColoursPickedFromLogo(false)
    if (!file) return

    setExtractingPalette(true)
    try {
      const palette = await extractBrandPalette(file)
      setLogoAnalysis(palette.analysis ?? null)
      setFormState((currentFormState) => ({
        ...currentFormState,
        primary_colour: palette.primary,
        secondary_colour: palette.secondary,
        accent_colour: palette.accent,
      }))
      setColoursPickedFromLogo(true)
    } catch (error) {
      showErrorNotice(error instanceof Error ? error.message : 'Logo colours could not be suggested. You can choose them manually.')
    } finally {
      setExtractingPalette(false)
    }
  }

  const saveBranding = async () => {
    if (!activeTenant?.id || !supabase || !canEditBranding || extractingPalette) return

    setSaving(true)

    try {
      let payload = {
        ...toBrandingPayload(formState, branding),
        patient_facing_display_name: previewDisplayName,
      }

      if (logoFile) {
        const uploadedLogo = await uploadDocumentFile(supabase, {
          tenantId: activeTenant.id,
          bucketId: 'practice-assets',
          patientId: null,
          practiceBrandingId: branding?.id ?? null,
          documentCategory: 'practice_logo',
          file: logoFile,
          sharingScope: 'practice',
          metadata: {
            source: 'practice_branding',
            display_name: previewDisplayName,
          },
        })
        if (!uploadedLogo.object_path) throw new Error('The logo uploaded, but its storage path was missing.')
        payload = {
          ...payload,
          logo_url: uploadedLogo.object_path,
        }
      }

      const result = branding?.id
        ? await supabase
            .from('practice_branding')
            .update(payload satisfies PracticeBrandingUpdate)
            .eq('id', branding.id)
            .eq('tenant_id', activeTenant.id)
            .select()
            .single()
        : await supabase
            .from('practice_branding')
            .insert({ ...payload, tenant_id: activeTenant.id })
            .select()
            .single()

      if (result.error) throw result.error

      const savedBranding = result.data as PracticeBrandingRow
      if (logoFile && savedBranding.logo_url !== payload.logo_url) {
        throw new Error('The logo uploaded, but it was not linked to the practice.')
      }
      setBranding(savedBranding)
      setFormState(formFromBranding(savedBranding))
      setLogoFile(null)
      showSuccessNotice(logoFile ? 'Practice branding saved and logo uploaded.' : hasExistingBranding ? 'Practice branding updated.' : 'Practice branding created.')
      setIsEditing(false)
    } catch (error) {
      showErrorNotice(error instanceof Error ? error.message : 'Practice branding could not be saved.')
      setSaving(false)
      return
    }
    setSaving(false)
  }

  if (loading) {
    return <LoadingState title="Loading practice branding" description="Checking active tenant branding configuration." />
  }

  if (loadError) {
    return (
      <ErrorState
        title="Practice branding unavailable"
        description={loadError}
        actions={!isSupabaseConfigured ? undefined : <Button variant="secondary" onClick={() => window.location.reload()}>Retry</Button>}
      />
    )
  }

  return (
    <div className="practice-branding-page">
      {!hasExistingBranding && (
        <Card className="practice-profile-notice">
          <strong>Branding configuration not created yet.</strong>
          <span>Review the sensible defaults below and save to create branding settings for this tenant.</span>
        </Card>
      )}

      <div className="practice-branding-layout">
        <Card className="practice-profile-form-card">
          <div className="practice-profile-form-header">
            <div>
              <span>{hasExistingBranding ? (isEditing ? 'Edit branding' : 'Saved branding') : 'Create branding'}</span>
              <h3>Branding configuration</h3>
            </div>
            {canEditBranding && hasExistingBranding && (
              <EditSaveControls
                isEditing={isEditing}
                isSaving={saving || extractingPalette}
                onEdit={() => setIsEditing(true)}
                onSave={saveBranding}
                editLabel="Edit practice branding"
                saveLabel="Save practice branding"
              />
            )}
            {canEditBranding && !hasExistingBranding && (
              <Button disabled={saving || extractingPalette} onClick={saveBranding}>
                {extractingPalette ? 'Analysing logo' : saving ? 'Saving' : 'Save Branding'}
              </Button>
            )}
          </div>

          {!showEditableFields ? (
            <div className="practice-branding-saved">
              <div className="practice-branding-saved-identity">
                {logoPreviewUrl ? <img className="practice-logo-thumb" src={logoPreviewUrl} alt="Practice logo" /> : <span className="practice-logo-empty">No logo yet</span>}
                <strong>{previewDisplayName}</strong>
              </div>
              <div className="practice-branding-swatches">
                {[
                  ['Primary', formState.primary_colour],
                  ['Secondary', formState.secondary_colour],
                  ['Accent', formState.accent_colour],
                ].map(([label, colour]) => (
                  <span className="practice-branding-swatch" key={label}>
                    <i style={{ background: colour }} aria-hidden="true" />
                    {label} {colour}
                  </span>
                ))}
              </div>
              <div className="practice-branding-flags">
                {[
                  ['Documents', formState.document_branding_enabled],
                  ['Patient Link', formState.patient_link_branding_enabled],
                  ['Communication', formState.communication_branding_enabled],
                ].map(([label, enabled]) => (
                  <span className={`practice-branding-flag${enabled ? ' is-on' : ' is-off'}`} key={String(label)}>
                    <b aria-hidden="true">{enabled ? '✓' : '×'}</b>
                    {label}
                  </span>
                ))}
              </div>
            </div>
          ) : (
          <div className="settings-form-grid practice-branding-form">
            <EditableField label="Practice display name" isEditing={false} value={previewDisplayName}>{null}</EditableField>
            <div className="ui-readonly-field practice-logo-field">
              <span>Logo</span>
              {logoPreviewUrl ? <img className="practice-logo-thumb" src={logoPreviewUrl} alt="Practice logo" /> : <strong>No logo yet</strong>}
            </div>
            {showEditableFields && (
              <>
                <FileUploadField
                  label="Upload logo"
                  accept="image/png,image/jpeg"
                  disabled={isReadOnly}
                  fileName={logoFile?.name}
                  helper={logoFile ? (extractingPalette ? 'Picking colours from your logo…' : `${logoFile.name} selected (${formatFileSize(logoFile.size)}).`) : undefined}
                  onFile={selectLogoFile}
                />
                <div className="practice-logo-guidance" aria-label="Recommended logo specifications">
                  <span><b aria-hidden="true">✓</b> Square: 800 × 800 px or larger</span>
                  <span><b aria-hidden="true">✓</b> Rectangular: 1200 × 600 px or larger</span>
                  <span><b aria-hidden="true">✓</b> PNG or JPG, maximum 5 MB</span>
                  <span><b aria-hidden="true">✓</b> Transparent PNG preferred</span>
                  {logoAnalysis && (
                    <strong className={logoAnalysis.idealDimensions && logoAnalysis.supportedSize ? 'is-ideal' : 'needs-attention'}>
                      {logoAnalysis.width} × {logoAnalysis.height} px · {logoAnalysis.shape === 'landscape' ? 'Rectangular' : logoAnalysis.shape === 'square' ? 'Square' : 'Unusual shape'}
                      {logoAnalysis.idealDimensions && logoAnalysis.supportedSize ? ' · Ideal' : ' · May not fill the available space'}
                      {logoAnalysis.hasTransparency ? ' · Transparent background' : ''}
                    </strong>
                  )}
                </div>
              </>
            )}
            <EditableField label="Primary colour" isEditing={showEditableFields} value={formState.primary_colour}>
              <input type="color" value={formState.primary_colour} disabled={isReadOnly} onChange={(event) => updateField('primary_colour', event.target.value)} />
            </EditableField>
            <EditableField label="Secondary colour" isEditing={showEditableFields} value={formState.secondary_colour}>
              <input type="color" value={formState.secondary_colour} disabled={isReadOnly} onChange={(event) => updateField('secondary_colour', event.target.value)} />
            </EditableField>
            <EditableField label="Accent colour" isEditing={showEditableFields} value={formState.accent_colour}>
              <input type="color" value={formState.accent_colour} disabled={isReadOnly} onChange={(event) => updateField('accent_colour', event.target.value)} />
            </EditableField>
            {coloursPickedFromLogo && <small className="field-helper">Colours picked from your logo, change any you like</small>}
          </div>
          )}

          {showEditableFields && <div className="practice-billing-toggle-grid">
            <label className="practice-number-toggle">
              <input type="checkbox" checked={formState.document_branding_enabled} disabled={isReadOnly} onChange={(event) => updateField('document_branding_enabled', event.target.checked)} />
              <span>Document branding enabled</span>
            </label>
            <label className="practice-number-toggle">
              <input type="checkbox" checked={formState.patient_link_branding_enabled} disabled={isReadOnly} onChange={(event) => updateField('patient_link_branding_enabled', event.target.checked)} />
              <span>Patient Link branding enabled</span>
            </label>
            <label className="practice-number-toggle">
              <input type="checkbox" checked={formState.communication_branding_enabled} disabled={isReadOnly} onChange={(event) => updateField('communication_branding_enabled', event.target.checked)} />
              <span>Communication branding enabled</span>
            </label>
          </div>}
        </Card>

      </div>

      <PracticeBrandPreviewGallery
        displayName={previewDisplayName}
        logoUrl={logoPreviewUrl}
        primary={formState.primary_colour}
        secondary={formState.secondary_colour}
        accent={formState.accent_colour}
        practiceDetails={[mainLocation?.location_name || 'Main location', formatLocationAddress(mainLocation) || 'Main location address not configured', mainLocation?.contact_email ?? '', mainLocation?.contact_phone ?? '']}
        bankDetails={invoiceBankAccount ? [invoiceBankAccount.bank_name, `Account ${invoiceBankAccount.account_number}${invoiceBankAccount.branch_code ? ` · Branch ${invoiceBankAccount.branch_code}` : ''}`, `Account holder: ${invoiceBankAccount.account_holder}`] : ['No default bank account configured']}
      />
    </div>
  )
}

type BrandTemplateProps = {
  displayName: string
  logoUrl: string
  primary: string
  secondary?: string
  accent?: string
  expanded?: boolean
  onOpen?: () => void
  practiceDetails?: string[]
  bankDetails?: string[]
}

function PreviewExpandButton({ label, onOpen }: { label: string; onOpen?: () => void }) {
  if (!onOpen) return null
  return (
    <button type="button" className="practice-brand-preview-expand" aria-label={label} title={label} onClick={onOpen}>
      <EyeIcon />
    </button>
  )
}

export function InvoiceBrandPreview({ displayName, logoUrl, primary, secondary = '#FCEFE8', accent = '#FC844C', expanded = false, onOpen, practiceDetails = [], bankDetails = [] }: BrandTemplateProps) {
  return (
    <article className={`practice-brand-template practice-brand-invoice-template${expanded ? ' is-expanded' : ''}`}>
      <div className="practice-brand-template-topline" style={{ background: primary }} />
      <PreviewExpandButton label="View full invoice preview" onOpen={onOpen} />
      <section className="practice-brand-invoice-masthead" style={{ background: secondary }}>
        <header>
          <BrandPreviewIdentity displayName={displayName} logoUrl={logoUrl} />
          <div className="practice-brand-invoice-heading"><strong>INVOICE</strong><span>INV-000124</span><small>20 October 2026</small></div>
        </header>
        <div className="practice-brand-invoice-parties">
          <div><span>Practice details</span><strong>{displayName}</strong>{practiceDetails.filter(Boolean).map((detail) => <small key={detail}>{detail}</small>)}<small>Jane Smith</small><small>Occupational Therapist</small><small>Practice number: 0123456</small></div>
          <div><span>Invoice to</span><strong>Preview Patient</strong><small>24 Client Avenue, Johannesburg</small><small>patient@example.co.za</small></div>
          <div><span>Patient</span><strong>Preview Patient</strong><small>DOB: 12 Apr 2018</small></div>
        </div>
        <div className="practice-brand-invoice-total" style={{ background: accent }}><span>Total due</span><strong>{expanded ? 'R1,300.00' : 'R850.00'}</strong></div>
      </section>
      <div className="practice-brand-invoice-table">
        <div className="practice-brand-invoice-table-head" style={{ color: primary }}><span>Item description</span><span>Unit price</span><span>Qty</span><span>Total</span></div>
        <div className="practice-brand-invoice-table-row"><span><strong>Physiotherapy session</strong><small>20 Oct 2026 · Z50.1 (PT001)</small></span><span>R850.00</span><span>1</span><strong>R850.00</strong></div>
        {expanded && <div className="practice-brand-invoice-table-row"><span><strong>Initial assessment</strong><small>20 Oct 2026 · Z50.1 (PT002)</small></span><span>R450.00</span><span>1</span><strong>R450.00</strong></div>}
      </div>
      <div className="practice-brand-invoice-summary">
        <div><span>Payment details</span>{bankDetails.map((detail, index) => index === 0 ? <strong key={detail}>{detail}</strong> : <small key={detail}>{detail}</small>)}<small>Use your SURNAME as reference</small></div>
        <dl><div><dt>Subtotal</dt><dd>{expanded ? 'R1,300.00' : 'R850.00'}</dd></div><div><dt>Tax</dt><dd>R0.00</dd></div><div><dt>Outstanding balance</dt><dd>{expanded ? 'R1,300.00' : 'R850.00'}</dd></div></dl>
      </div>
      <footer>
        <div className="practice-brand-invoice-terms"><strong>Terms &amp; notes</strong><span>Payment is due within 7 days. Use your SURNAME as reference.</span></div>
        <div className="practice-brand-invoice-supported" aria-label="This practice is supported by AlliDesk."><span>This practice is supported by</span><img src="/assets/Allidesk_Blue_Logo%20copy.png" alt="AlliDesk" /><span aria-hidden="true">.</span></div>
      </footer>
    </article>
  )
}

export function EmailBrandPreview({ displayName, logoUrl, primary, secondary = '#FCEFE8', accent = '#FC844C', expanded = false, onOpen }: BrandTemplateProps) {
  return (
    <article className={`practice-brand-template practice-brand-email-template${expanded ? ' is-expanded' : ''}`}>
      <PreviewExpandButton label="View full email preview" onOpen={onOpen} />
      <header style={{ background: primary }}><BrandPreviewIdentity displayName={displayName} logoUrl={logoUrl} inverse /></header>
      <div className="practice-brand-email-body">
        <span>Appointment confirmation</span>
        <h4>Your appointment is confirmed</h4>
        <p>Hello Preview Patient, your appointment is booked for Tuesday at 10:00.</p>
        {expanded && <><p>Your session will take place at the Main Practice with your treating therapist. Please arrive ten minutes early.</p><p>Use the button below to review the appointment details.</p></>}
        <button type="button" className="practice-brand-email-cta" tabIndex={-1} style={{ background: accent }}>View appointment</button>
      </div>
      <footer style={{ color: secondary }}>{displayName}</footer>
    </article>
  )
}

export function ReportBrandPreview({ displayName, logoUrl, primary, secondary = '#FCEFE8', expanded = false, onOpen }: BrandTemplateProps) {
  return (
    <article className={`practice-brand-template practice-brand-report-template${expanded ? ' is-expanded' : ''}`}>
      <PreviewExpandButton label="View full report preview" onOpen={onOpen} />
      <header><BrandPreviewIdentity displayName={displayName} logoUrl={logoUrl} /><span>CONFIDENTIAL</span></header>
      <div className="practice-brand-report-title" style={{ borderColor: primary }}><span>Clinical report</span><h4>Progress Summary</h4><p>Preview Patient · 20 October 2026</p></div>
      <div className="practice-brand-report-copy">
        <strong>Overview</strong><i /><i />
        <strong>Clinical progress</strong><i /><i /><i />
        {expanded && <><strong>Recommendations</strong><i /><i /><i /><strong>Plan</strong><i /><i /></>}
      </div>
      <footer style={{ background: secondary }} />
    </article>
  )
}

const BRAND_PREVIEW_NATURAL_WIDTH = 420

function ScaledBrandPreview({ children }: { children: ReactNode }) {
  const frameRef = useRef<HTMLDivElement>(null)
  const innerRef = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(1)
  const [frameHeight, setFrameHeight] = useState<number>()

  useEffect(() => {
    const frame = frameRef.current
    const inner = innerRef.current
    if (!frame || !inner) return

    const update = () => {
      const nextScale = Math.min(1, frame.clientWidth / BRAND_PREVIEW_NATURAL_WIDTH)
      setScale(nextScale)
      setFrameHeight(inner.scrollHeight * nextScale)
    }

    update()
    const observer = new ResizeObserver(update)
    observer.observe(frame)
    observer.observe(inner)
    return () => observer.disconnect()
  }, [])

  return (
    <div ref={frameRef} className="practice-brand-preview-thumb" style={frameHeight ? { height: frameHeight } : undefined}>
      <div
        ref={innerRef}
        className="practice-brand-preview-thumb-inner"
        style={{ width: BRAND_PREVIEW_NATURAL_WIDTH, transform: `scale(${scale})` }}
      >
        {children}
      </div>
    </div>
  )
}

function BrandPreviewIdentity({ displayName, logoUrl, inverse = false }: { displayName: string; logoUrl: string; inverse?: boolean }) {
  return (
    <div className={`practice-brand-preview-identity${inverse ? ' inverse' : ''}`}>
      {logoUrl ? <img src={logoUrl} alt="" /> : <span style={{ color: inverse ? 'white' : undefined }}>{displayName.slice(0, 1).toUpperCase()}</span>}
      <strong>{displayName}</strong>
    </div>
  )
}

export function PracticeBrandPreviewGallery({
  displayName,
  logoUrl,
  primary,
  secondary = '#FCEFE8',
  accent = '#FC844C',
  practiceDetails = [],
  bankDetails = [],
}: {
  displayName: string
  logoUrl: string
  primary: string
  secondary?: string
  accent?: string
  practiceDetails?: string[]
  bankDetails?: string[]
}) {
  const [expandedPreview, setExpandedPreview] = useState<BrandPreviewType | null>(null)

  useEffect(() => {
    if (!expandedPreview) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setExpandedPreview(null)
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [expandedPreview])

  return (
    <>
      <section className="practice-brand-template-section" aria-label="Customer-facing brand previews">
        <div className="practice-brand-template-heading">
          <span>Customer view</span>
          <h3>Brand previews</h3>
        </div>
        <div className="practice-brand-template-grid">
          <ScaledBrandPreview>
            <InvoiceBrandPreview displayName={displayName} logoUrl={logoUrl} primary={primary} secondary={secondary} accent={accent} practiceDetails={practiceDetails} bankDetails={bankDetails} onOpen={() => setExpandedPreview('invoice')} />
          </ScaledBrandPreview>
          <ScaledBrandPreview>
            <EmailBrandPreview displayName={displayName} logoUrl={logoUrl} primary={primary} secondary={secondary} accent={accent} onOpen={() => setExpandedPreview('email')} />
          </ScaledBrandPreview>
          <ScaledBrandPreview>
            <ReportBrandPreview displayName={displayName} logoUrl={logoUrl} primary={primary} secondary={secondary} onOpen={() => setExpandedPreview('report')} />
          </ScaledBrandPreview>
        </div>
      </section>
      {expandedPreview && (
        <div className="modal-backdrop practice-brand-preview-backdrop" role="presentation" onMouseDown={(event) => { if (event.currentTarget === event.target) setExpandedPreview(null) }}>
          <section className="modal-window practice-brand-preview-modal" role="dialog" aria-modal="true" aria-labelledby="brand-preview-title">
            <header className="practice-brand-preview-modal-header">
              <div>
                <span>Customer view</span>
                <h3 id="brand-preview-title">{expandedPreview === 'invoice' ? 'Invoice preview' : expandedPreview === 'email' ? 'Email preview' : 'Report preview'}</h3>
              </div>
              <CloseButton onClick={() => setExpandedPreview(null)} />
            </header>
            <div className="practice-brand-preview-modal-body">
              {expandedPreview === 'invoice' && <InvoiceBrandPreview displayName={displayName} logoUrl={logoUrl} primary={primary} secondary={secondary} accent={accent} practiceDetails={practiceDetails} bankDetails={bankDetails} expanded />}
              {expandedPreview === 'email' && <EmailBrandPreview displayName={displayName} logoUrl={logoUrl} primary={primary} secondary={secondary} accent={accent} expanded />}
              {expandedPreview === 'report' && <ReportBrandPreview displayName={displayName} logoUrl={logoUrl} primary={primary} secondary={secondary} expanded />}
            </div>
          </section>
        </div>
      )}
    </>
  )
}

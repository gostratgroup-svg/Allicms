import { useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '../auth/AuthContext'
import { PasswordInput } from '../components/PasswordInput'
import { onboardingClient, type SetupChecklist } from '../lib/onboardingClient'
import { resolvePracticeLogoSrc, uploadDocumentFile } from '../lib/storageDocuments'
import { supabase } from '../lib/supabase'
import { extractBrandPalette } from '../lib/logoBrandPalette'
import { PracticeBrandPreviewGallery } from './PracticeBranding'
import { PriceListImportPanel } from './PriceListImportPanel'

const FIXED_LOGO_POSITION = 'top_left'

type SetupStep = 'branding' | 'banking' | 'vat' | 'prices' | 'therapist' | 'staff'

const setupSteps: Array<{ id: SetupStep; label: string; optional?: boolean }> = [
  { id: 'branding', label: 'Branding' },
  { id: 'banking', label: 'Banking' },
  { id: 'vat', label: 'VAT' },
  { id: 'prices', label: 'Services and prices' },
  { id: 'therapist', label: 'Therapists', optional: true },
  { id: 'staff', label: 'Staff', optional: true },
]

function stepDone(checklist: SetupChecklist, step: SetupStep) {
  if (step === 'branding') return Boolean(checklist.branding_saved)
  if (step === 'banking') return Boolean(checklist.banking_saved)
  if (step === 'vat') return Boolean(checklist.vat_saved)
  if (step === 'prices') return Boolean(checklist.prices_ready)
  if (step === 'therapist') return Boolean(checklist.therapist_done)
  return Boolean(checklist.staff_done)
}

function nextIncompleteRequiredStep(checklist: SetupChecklist): SetupStep {
  if (!checklist.branding_saved) return 'branding'
  if (!checklist.banking_saved) return 'banking'
  if (!checklist.vat_saved) return 'vat'
  if (!checklist.prices_ready) return 'prices'
  if (!checklist.therapist_done) return 'therapist'
  return 'staff'
}

export function PracticeSetupChecklist({ onFinished }: { onFinished: () => void }) {
  const { activeTenant, profile } = useAuth()
  const [checklist, setChecklist] = useState<SetupChecklist | null>(null)
  const [step, setStep] = useState<SetupStep>('branding')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const refresh = async () => {
    const client = onboardingClient()
    if (!client) return null
    const { data, error: loadError } = await client.rpc('get_practice_setup_checklist')
    if (loadError) {
      setError(loadError.message)
      return null
    }
    const next = data as SetupChecklist
    setChecklist(next)
    if (!next.required) onFinished()
    return next
  }

  useEffect(() => {
    void refresh()
  }, [])

  const mark = async (name: string) => {
    const client = onboardingClient()
    if (!client) return false
    const { data, error: markError } = await client.rpc('mark_practice_setup_step', { step_input: name })
    if (markError) {
      setError(markError.message)
      return false
    }
    setChecklist(data as SetupChecklist)
    setError('')
    return true
  }

  if (!checklist?.required) return null

  const requiredDone = [checklist.branding_saved, checklist.banking_saved, checklist.vat_saved, checklist.prices_ready].filter(Boolean).length

  const advanceAfterSave = (nextChecklist: SetupChecklist | null) => {
    if (nextChecklist) setStep(nextIncompleteRequiredStep(nextChecklist))
  }

  return (
    <main className="onboarding-shell setup-shell">
      <section className={`onboarding-card setup-card${step === 'branding' ? ' setup-card-branding' : ''}`}>
        <img src="/assets/Allidesk_Main_Logo%20copy.png" alt="AlliDesk" />
        <p>First login</p>
        <h1>Set up {activeTenant?.practice_name || 'your practice'}</h1>
        <p>Branding, banking, VAT, and services must be saved before the practice can run. Therapists and staff can wait.</p>
        <div className="setup-progress">
          <div className="setup-progress-copy">
            <strong>{requiredDone} of 4 required steps done</strong>
            <span>Therapists and staff are optional.</span>
          </div>
          <div className="setup-progress-bar" role="progressbar" aria-valuemin={0} aria-valuemax={4} aria-valuenow={requiredDone} aria-label="Required setup progress">
            <span style={{ width: `${(requiredDone / 4) * 100}%` }} />
          </div>
          <ol className="setup-steps">
            {setupSteps.map((item) => {
              const done = stepDone(checklist, item.id)
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    className={`setup-step-chip${done ? ' done' : ''}${step === item.id ? ' current' : ''}${item.optional ? ' optional' : ''}`}
                    aria-current={step === item.id ? 'step' : undefined}
                    onClick={() => setStep(item.id)}
                  >
                    {done && <span aria-hidden="true">✓</span>}
                    {item.label}
                    {item.optional && <small>Optional</small>}
                  </button>
                </li>
              )
            })}
          </ol>
        </div>
        {error && <p className="onboarding-error">{error}</p>}
        {step === 'branding' && <BrandingStep tenantId={activeTenant?.id ?? ''} displayName={activeTenant?.practice_name || 'Your practice'} onSaved={async () => { if (await mark('branding')) advanceAfterSave(await refresh()) }} />}
        {step === 'banking' && <BankingStep tenantId={activeTenant?.id ?? ''} onSaved={async () => { if (await mark('banking')) advanceAfterSave(await refresh()) }} />}
        {step === 'vat' && <VatStep tenantId={activeTenant?.id ?? ''} onSaved={async () => { if (await mark('vat')) advanceAfterSave(await refresh()) }} />}
        {step === 'prices' && <PricesStep tenantId={activeTenant?.id ?? ''} onSaved={async () => { if (await mark('prices')) advanceAfterSave(await refresh()) }} />}
        {step === 'therapist' && (
          <TherapistStep
            tenantId={activeTenant?.id ?? ''}
            displayName={[profile?.first_name, profile?.last_name].filter(Boolean).join(' ') || profile?.email || 'Therapist'}
            profileEmail={profile?.email ?? ''}
            profilePhone={profile?.phone ?? ''}
            profileId={profile?.id ?? ''}
            onDone={async () => { if (await mark('therapist')) setStep('staff') }}
          />
        )}
        {step === 'staff' && (
          <StaffStep
            onDone={async () => {
              if (await mark('staff')) {
                if (await mark('finish')) onFinished()
              }
            }}
          />
        )}
        {checklist.musts_done && checklist.therapist_done && step !== 'staff' && (
          <div className="setup-nav">
            <button type="button" disabled={saving} onClick={() => void (async () => {
              setSaving(true)
              if (await mark('finish')) onFinished()
              setSaving(false)
            })()}>Finish setup</button>
          </div>
        )}
      </section>
    </main>
  )
}

export function BrandingStep({ tenantId, displayName, onSaved }: { tenantId: string; displayName: string; onSaved: () => Promise<void> }) {
  const [primaryColour, setPrimaryColour] = useState('#281878')
  const [secondaryColour, setSecondaryColour] = useState('#FCEFE8')
  const [accentColour, setAccentColour] = useState('#FC844C')
  const [logoFile, setLogoFile] = useState<File | null>(null)
  const [logoPreviewUrl, setLogoPreviewUrl] = useState('')
  const [existingLogoUrl, setExistingLogoUrl] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [extractingPalette, setExtractingPalette] = useState(false)
  const [coloursPickedFromLogo, setColoursPickedFromLogo] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    const client = onboardingClient()
    if (!client || !tenantId) return
    void client.from('practice_branding').select('logo_url, primary_colour, secondary_colour, accent_colour').eq('tenant_id', tenantId).is('deleted_at', null).maybeSingle().then(({ data }) => {
      if (!data) return
      if (data.primary_colour) setPrimaryColour(data.primary_colour)
      if (data.secondary_colour) setSecondaryColour(data.secondary_colour)
      if (data.accent_colour) setAccentColour(data.accent_colour)
      setExistingLogoUrl(data.logo_url)
    })
  }, [tenantId])

  useEffect(() => {
    if (logoFile) {
      const objectUrl = URL.createObjectURL(logoFile)
      setLogoPreviewUrl(objectUrl)
      return () => URL.revokeObjectURL(objectUrl)
    }
    const client = onboardingClient()
    let cancelled = false
    void resolvePracticeLogoSrc(client as never, existingLogoUrl).then((signedUrl) => {
      if (!cancelled) setLogoPreviewUrl(signedUrl)
    })
    return () => {
      cancelled = true
    }
  }, [logoFile, existingLogoUrl])

  const save = async (event: FormEvent) => {
    event.preventDefault()
    if (!supabase || !tenantId) return
    setSaving(true)
    setError('')
    try {
      const existing = await supabase.from('practice_branding').select('id, logo_url').eq('tenant_id', tenantId).is('deleted_at', null).maybeSingle()
      if (existing.error) throw new Error(existing.error.message)
      let logoUrl = existing.data?.logo_url || existingLogoUrl
      if (logoFile) {
        const uploadedLogo = await uploadDocumentFile(supabase, {
          tenantId,
          bucketId: 'practice-assets',
          patientId: null,
          practiceBrandingId: existing.data?.id ?? null,
          documentCategory: 'practice_logo',
          file: logoFile,
          sharingScope: 'practice',
          metadata: { source: 'practice_onboarding' },
        })
        if (!uploadedLogo.object_path) throw new Error('The logo uploaded, but its storage path was missing.')
        logoUrl = uploadedLogo.object_path
      }
      const payload = {
        tenant_id: tenantId,
        invoice_logo_position: FIXED_LOGO_POSITION,
        statement_logo_position: FIXED_LOGO_POSITION,
        logo_url: logoUrl,
        primary_colour: primaryColour,
        secondary_colour: secondaryColour,
        accent_colour: accentColour,
        document_branding_enabled: true,
      }
      const result = existing.data?.id
        ? await supabase.from('practice_branding').update(payload).eq('id', existing.data.id).eq('tenant_id', tenantId).select('id, logo_url').single()
        : await supabase.from('practice_branding').insert(payload).select('id, logo_url').single()
      if (result.error) throw new Error(result.error.message)
      if (logoFile && result.data?.logo_url !== logoUrl) {
        throw new Error('The logo uploaded, but it was not linked to the practice.')
      }
      await onSaved()
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Branding could not be saved.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={(event) => void save(event)}>
      <h2>Branding</h2>
      <p>Upload your logo (optional) and choose your colours. This is how your invoices will look.</p>
      <label>
        <span>Logo</span>
        <input
          type="file"
          accept="image/png,image/jpeg"
          disabled={extractingPalette || saving}
          onChange={(event) => {
            const file = event.target.files?.[0] ?? null
            setLogoFile(file)
            setColoursPickedFromLogo(false)
            if (!file) return
            setExtractingPalette(true)
            setError('')
            void extractBrandPalette(file).then((palette) => {
              setPrimaryColour(palette.primary)
              setSecondaryColour(palette.secondary)
              setAccentColour(palette.accent)
              setColoursPickedFromLogo(true)
            }).catch((paletteError: unknown) => {
              setError(paletteError instanceof Error ? paletteError.message : 'Logo colours could not be picked. You can choose them manually.')
            }).finally(() => {
              setExtractingPalette(false)
            })
          }}
        />
      </label>
      {extractingPalette && <p className="onboarding-hint">Picking colours from your logo…</p>}
      {coloursPickedFromLogo && <p className="onboarding-hint">Colours picked from your logo, change any you like</p>}
      <div className="setup-branding-colours">
        <label><span>Primary colour</span><input type="color" value={primaryColour} onChange={(event) => { setPrimaryColour(event.target.value); setColoursPickedFromLogo(false) }} /></label>
        <label><span>Secondary colour</span><input type="color" value={secondaryColour} onChange={(event) => { setSecondaryColour(event.target.value); setColoursPickedFromLogo(false) }} /></label>
        <label><span>Accent colour</span><input type="color" value={accentColour} onChange={(event) => { setAccentColour(event.target.value); setColoursPickedFromLogo(false) }} /></label>
      </div>
      <div className="setup-branding-preview">
        <PracticeBrandPreviewGallery
          displayName={displayName}
          logoUrl={logoPreviewUrl}
          primary={primaryColour}
          secondary={secondaryColour}
          accent={accentColour}
          practiceDetails={['Main location', 'Practice address', 'Practice email', 'Practice phone']}
          bankDetails={['Bank details appear after banking is saved']}
        />
      </div>
      {error && <p className="onboarding-error">{error}</p>}
      <button type="submit" disabled={saving || extractingPalette}>{saving ? 'Saving…' : extractingPalette ? 'Picking colours…' : 'Save branding'}</button>
    </form>
  )
}

function BankingStep({ tenantId, onSaved }: { tenantId: string; onSaved: () => Promise<void> }) {
  const [bankName, setBankName] = useState('')
  const [holder, setHolder] = useState('')
  const [accountNumber, setAccountNumber] = useState('')
  const [branchCode, setBranchCode] = useState('')
  const [prefix, setPrefix] = useState('INV')
  const [startingNumber, setStartingNumber] = useState('1')
  const [terms, setTerms] = useState('7')
  const [therapistBank, setTherapistBank] = useState(false)
  const [therapistHolder, setTherapistHolder] = useState('')
  const [therapistBankName, setTherapistBankName] = useState('')
  const [therapistAccount, setTherapistAccount] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const save = async (event: FormEvent) => {
    event.preventDefault()
    const client = onboardingClient()
    if (!client || !tenantId) return
    setSaving(true)
    setError('')
    try {
      const inserted = await client.from('bank_accounts').insert({
        tenant_id: tenantId,
        owner_type: 'tenant',
        bank_name: bankName.trim(),
        account_holder: holder.trim(),
        account_number: accountNumber.trim(),
        branch_code: branchCode.trim() || null,
        is_default: true,
        is_active: true,
      }).select('id').single()
      if (inserted.error || !inserted.data) throw new Error(inserted.error?.message || 'Bank account could not be saved.')
      const billing = await client.from('billing_settings').update({
        default_bank_account_id: inserted.data.id,
        invoice_prefix: prefix.trim() || 'INV',
        next_invoice_number: Number(startingNumber) || 1,
        payment_terms_days: Number(terms) || 7,
        allow_therapist_billing: true,
        allow_therapist_bank_accounts: true,
      }).eq('tenant_id', tenantId)
      if (billing.error) throw new Error(billing.error.message)
      if (therapistBank && therapistAccount.trim()) {
        const therapist = await client.from('therapist_profiles').select('id').eq('tenant_id', tenantId).is('deleted_at', null).limit(1).maybeSingle()
        if (therapist.data?.id) {
          await client.from('bank_accounts').insert({
            tenant_id: tenantId,
            owner_type: 'therapist',
            owner_id: therapist.data.id,
            bank_name: therapistBankName.trim() || bankName.trim(),
            account_holder: therapistHolder.trim() || holder.trim(),
            account_number: therapistAccount.trim(),
            is_default: true,
            is_active: true,
          })
        }
      }
      await onSaved()
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Banking could not be saved.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={(event) => void save(event)}>
      <h2>Banking</h2>
      <p>Confirm the invoice defaults, then save the practice bank account used on invoices.</p>
      <label><span>Bank name</span><input required value={bankName} onChange={(event) => setBankName(event.target.value)} /></label>
      <label><span>Account holder</span><input required value={holder} onChange={(event) => setHolder(event.target.value)} /></label>
      <label><span>Account number</span><input required value={accountNumber} onChange={(event) => setAccountNumber(event.target.value)} /></label>
      <label><span>Branch code</span><input value={branchCode} onChange={(event) => setBranchCode(event.target.value)} /></label>
      <label><span>Invoice prefix</span><input value={prefix} onChange={(event) => setPrefix(event.target.value)} /></label>
      <label><span>Starting invoice number</span><input value={startingNumber} onChange={(event) => setStartingNumber(event.target.value)} /></label>
      <label><span>Payment terms (days)</span><input value={terms} onChange={(event) => setTerms(event.target.value)} /></label>
      <label className="onboarding-check"><input type="checkbox" checked={therapistBank} onChange={(event) => setTherapistBank(event.target.checked)} /> A therapist will bill with their own bank account</label>
      {therapistBank && (
        <>
          <p>Therapist billing is turned on. You can add the therapist bank now, or later from Practice banking after the therapist profile exists.</p>
          <label><span>Therapist bank</span><input value={therapistBankName} onChange={(event) => setTherapistBankName(event.target.value)} /></label>
          <label><span>Therapist account holder</span><input value={therapistHolder} onChange={(event) => setTherapistHolder(event.target.value)} /></label>
          <label><span>Therapist account number</span><input value={therapistAccount} onChange={(event) => setTherapistAccount(event.target.value)} /></label>
        </>
      )}
      {error && <p className="onboarding-error">{error}</p>}
      <button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save banking'}</button>
    </form>
  )
}

function VatStep({ tenantId, onSaved }: { tenantId: string; onSaved: () => Promise<void> }) {
  const [registered, setRegistered] = useState<'yes' | 'no' | ''>('')
  const [vatNumber, setVatNumber] = useState('')
  const [percentage, setPercentage] = useState('15')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const client = onboardingClient()
    if (!client || !tenantId) return
    void Promise.all([
      client.from('billing_settings').select('vat_registered, vat_percentage, vat_configured_at').eq('tenant_id', tenantId).is('deleted_at', null).maybeSingle(),
      client.from('practice_profiles').select('vat_number').eq('tenant_id', tenantId).is('deleted_at', null).maybeSingle(),
    ]).then(([billing, profile]) => {
      if (billing.data?.vat_configured_at) setRegistered(billing.data.vat_registered ? 'yes' : 'no')
      if (billing.data?.vat_percentage) setPercentage(String(billing.data.vat_percentage))
      if (profile.data?.vat_number) setVatNumber(profile.data.vat_number)
    })
  }, [tenantId])

  const save = async (event: FormEvent) => {
    event.preventDefault()
    const client = onboardingClient()
    if (!client || !tenantId) return
    if (!registered) {
      setError('Choose whether this practice is VAT registered.')
      return
    }
    if (registered === 'yes' && !vatNumber.trim()) {
      setError('Enter the practice VAT number.')
      return
    }
    setSaving(true)
    setError('')
    const { error: saveError } = await client.rpc('save_practice_vat_setting', {
      vat_registered_input: registered === 'yes',
      vat_percentage_input: registered === 'yes' ? Number(percentage) || 15 : 0,
      vat_number_input: registered === 'yes' ? vatNumber.trim() : null,
    })
    setSaving(false)
    if (saveError) {
      setError(saveError.message)
      return
    }
    await onSaved()
  }

  return (
    <form onSubmit={(event) => void save(event)}>
      <h2>VAT</h2>
      <p>Is your practice VAT registered?</p>
      <div className="setup-choice-grid" role="radiogroup" aria-label="Is your practice VAT registered?">
        <button type="button" className={`setup-choice-card${registered === 'yes' ? ' selected' : ''}`} aria-pressed={registered === 'yes'} onClick={() => setRegistered('yes')}>Yes</button>
        <button type="button" className={`setup-choice-card${registered === 'no' ? ' selected' : ''}`} aria-pressed={registered === 'no'} onClick={() => setRegistered('no')}>No</button>
      </div>
      {registered === 'yes' && (
        <div className="setup-vat-panel">
          <label><span>VAT number *</span><input required value={vatNumber} onChange={(event) => setVatNumber(event.target.value)} /></label>
          <label><span>VAT rate %</span><input value={percentage} onChange={(event) => setPercentage(event.target.value)} /></label>
        </div>
      )}
      {error && <p className="onboarding-error">{error}</p>}
      <button type="submit" disabled={saving || !registered}>{saving ? 'Saving…' : 'Save VAT'}</button>
    </form>
  )
}

type SavedService = {
  id: string
  procedure_name: string
  procedure_code: string | null
  price: number
  duration_minutes: number | null
}

const emptyServiceDraft = {
  procedure_name: '',
  procedure_code: '',
  price: '',
  duration_minutes: '',
}

function formatServicePrice(value: number) {
  return new Intl.NumberFormat('en-ZA', { style: 'currency', currency: 'ZAR' }).format(value)
}

function PricesStep({ tenantId, onSaved }: { tenantId: string; onSaved: () => Promise<void> }) {
  const [listName, setListName] = useState('Practice rates')
  const [priceListId, setPriceListId] = useState('')
  const [services, setServices] = useState<SavedService[]>([])
  const [formOpen, setFormOpen] = useState(false)
  const [editingId, setEditingId] = useState('')
  const [draft, setDraft] = useState(emptyServiceDraft)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const loadServices = async (listId: string) => {
    const client = onboardingClient()
    if (!client) return [] as SavedService[]
    const { data, error: loadError } = await client
      .from('price_list_items')
      .select('id, procedure_name, procedure_code, price, duration_minutes')
      .eq('price_list_id', listId)
      .is('deleted_at', null)
      .eq('is_active', true)
      .order('procedure_name', { ascending: true })
    if (loadError) {
      setError(loadError.message)
      return [] as SavedService[]
    }
    const next = (data ?? []) as SavedService[]
    setServices(next)
    return next
  }

  useEffect(() => {
    const client = onboardingClient()
    if (!client || !tenantId) return
    void client
      .from('price_lists')
      .select('id, name, is_default, is_active')
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
      .order('is_default', { ascending: false })
      .order('name', { ascending: true })
      .then(async ({ data, error: loadError }) => {
        if (loadError) {
          setError(loadError.message)
          return
        }
        const active = (data ?? []).find((list) => list.is_active) ?? data?.[0]
        if (!active) return
        setPriceListId(active.id)
        setListName(active.name || 'Practice rates')
        await loadServices(active.id)
      })
  }, [tenantId])

  const ensurePriceList = async () => {
    const client = onboardingClient()
    if (!client || !tenantId) return ''
    const name = listName.trim() || 'Practice rates'
    if (priceListId) {
      const updated = await client.from('price_lists').update({ name, is_active: true }).eq('id', priceListId)
      if (updated.error) throw new Error(updated.error.message)
      return priceListId
    }
    const created = await client.from('price_lists').insert({
      tenant_id: tenantId,
      name,
      is_default: true,
      is_active: true,
    }).select('id').single()
    if (created.error || !created.data) throw new Error(created.error?.message || 'The price list could not be saved.')
    setPriceListId(created.data.id)
    return created.data.id as string
  }

  const openCreate = () => {
    setEditingId('')
    setDraft(emptyServiceDraft)
    setFormOpen(true)
    setError('')
  }

  const openEdit = (service: SavedService) => {
    setEditingId(service.id)
    setDraft({
      procedure_name: service.procedure_name,
      procedure_code: service.procedure_code ?? '',
      price: String(service.price),
      duration_minutes: service.duration_minutes == null ? '' : String(service.duration_minutes),
    })
    setFormOpen(true)
    setError('')
  }

  const saveService = async () => {
    const client = onboardingClient()
    if (!client || !tenantId) return
    const procedureName = draft.procedure_name.trim()
    const price = Number(draft.price)
    const duration = draft.duration_minutes.trim() ? Number(draft.duration_minutes) : null
    if (!procedureName) {
      setError('Enter a service name.')
      return
    }
    if (!draft.price.trim() || !Number.isFinite(price) || price < 0) {
      setError('Enter a price in ZAR.')
      return
    }
    if (duration != null && (!Number.isInteger(duration) || duration <= 0)) {
      setError('Duration must be a whole number of minutes.')
      return
    }
    setSaving(true)
    setError('')
    try {
      const listId = await ensurePriceList()
      const payload = {
        procedure_name: procedureName,
        procedure_code: draft.procedure_code.trim() || null,
        price,
        duration_minutes: duration,
        is_active: true,
      }
      const result = editingId
        ? await client.from('price_list_items').update(payload).eq('id', editingId).eq('tenant_id', tenantId)
        : await client.from('price_list_items').insert({ ...payload, tenant_id: tenantId, price_list_id: listId })
      if (result.error) throw new Error(result.error.message)
      await loadServices(listId)
      setFormOpen(false)
      setEditingId('')
      setDraft(emptyServiceDraft)
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'The service could not be saved.')
    } finally {
      setSaving(false)
    }
  }

  const removeService = async (serviceId: string) => {
    const client = onboardingClient()
    if (!client || !tenantId || !priceListId) return
    setSaving(true)
    setError('')
    const { error: removeError } = await client
      .from('price_list_items')
      .update({ deleted_at: new Date().toISOString(), is_active: false })
      .eq('id', serviceId)
      .eq('tenant_id', tenantId)
    setSaving(false)
    if (removeError) {
      setError(removeError.message)
      return
    }
    await loadServices(priceListId)
    if (editingId === serviceId) {
      setFormOpen(false)
      setEditingId('')
      setDraft(emptyServiceDraft)
    }
  }

  return (
    <div className="setup-services">
      <h2>Services and prices</h2>
      <p>Add the services your practice offers and their prices. Bookings stay locked until this list has at least one service.</p>
      <label><span>Price list name</span><input value={listName} onChange={(event) => setListName(event.target.value)} /></label>
      <button type="button" onClick={openCreate}>+ Add service</button>
      {formOpen && (
        <div className="setup-service-form">
          <label><span>Service name *</span><input value={draft.procedure_name} onChange={(event) => setDraft((current) => ({ ...current, procedure_name: event.target.value }))} /></label>
          <label><span>Code</span><input value={draft.procedure_code} onChange={(event) => setDraft((current) => ({ ...current, procedure_code: event.target.value }))} /></label>
          <label><span>Price in ZAR *</span><input inputMode="decimal" value={draft.price} onChange={(event) => setDraft((current) => ({ ...current, price: event.target.value }))} /></label>
          <label><span>Duration in minutes</span><input inputMode="numeric" value={draft.duration_minutes} onChange={(event) => setDraft((current) => ({ ...current, duration_minutes: event.target.value }))} /></label>
          <div className="setup-service-form-actions">
            <button type="button" disabled={saving} onClick={() => void saveService()}>{saving ? 'Saving…' : editingId ? 'Save service' : 'Add service'}</button>
            <button type="button" className="setup-secondary-button" onClick={() => { setFormOpen(false); setEditingId(''); setDraft(emptyServiceDraft) }}>Cancel</button>
          </div>
        </div>
      )}
      {services.length > 0 && (
        <ul className="setup-service-list">
          {services.map((service) => (
            <li key={service.id}>
              <div>
                <strong>{service.procedure_name}</strong>
                <span>
                  {[service.procedure_code, formatServicePrice(service.price), service.duration_minutes ? `${service.duration_minutes} min` : '']
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </div>
              <div className="setup-service-row-actions">
                <button type="button" className="setup-secondary-button" onClick={() => openEdit(service)}>Edit</button>
                <button type="button" className="setup-secondary-button" disabled={saving} onClick={() => void removeService(service.id)}>Remove</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <PriceListImportPanel
        defaultListName={listName}
        saveRows={async (nextListName, goodRows) => {
          const client = onboardingClient()
          if (!client || !tenantId) throw new Error('The services could not be imported.')
          if (nextListName.trim()) setListName(nextListName.trim())
          const listId = await ensurePriceList()
          const inserted = await client.from('price_list_items').insert(goodRows.map((row) => ({
            tenant_id: tenantId,
            price_list_id: listId,
            procedure_name: row.procedure_name,
            procedure_code: row.procedure_code || null,
            price: Number(row.price),
            duration_minutes: row.duration_minutes ? Number(row.duration_minutes) : null,
            is_active: true,
          })))
          if (inserted.error) throw new Error(inserted.error.message)
          await loadServices(listId)
        }}
      />
      {error && <p className="onboarding-error">{error}</p>}
      {services.length > 0 && (
        <button type="button" disabled={saving} onClick={() => void onSaved()}>Continue</button>
      )}
    </div>
  )
}

type SavedTherapist = {
  id: string
  user_id: string | null
  display_name: string
  profession: string | null
  qualifications: string | null
  practice_number: string | null
  billing_email: string | null
  billing_phone: string | null
}

const emptyTherapistDraft = {
  display_name: '',
  email: '',
  phone: '',
  profession: '',
  qualifications: '',
  practice_number: '',
}

function TherapistStep({
  tenantId,
  displayName,
  profileEmail,
  profilePhone,
  profileId,
  onDone,
}: {
  tenantId: string
  displayName: string
  profileEmail: string
  profilePhone: string
  profileId: string
  onDone: () => Promise<void>
}) {
  const [therapists, setTherapists] = useState<SavedTherapist[]>([])
  const [formOpen, setFormOpen] = useState(false)
  const [editingId, setEditingId] = useState('')
  const [draft, setDraft] = useState(emptyTherapistDraft)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const loadTherapists = async () => {
    const client = onboardingClient()
    if (!client || !tenantId) return [] as SavedTherapist[]
    const { data, error: loadError } = await client
      .from('therapist_profiles')
      .select('id, user_id, display_name, profession, qualifications, practice_number, billing_email, billing_phone')
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
      .eq('is_active', true)
      .order('display_name', { ascending: true })
    if (loadError) {
      setError(loadError.message)
      return [] as SavedTherapist[]
    }
    const next = (data ?? []) as SavedTherapist[]
    setTherapists(next)
    return next
  }

  useEffect(() => {
    void loadTherapists()
  }, [tenantId])

  const openCreate = () => {
    const alreadyLinked = therapists.some((therapist) => therapist.user_id === profileId)
    setEditingId('')
    setDraft(alreadyLinked ? emptyTherapistDraft : {
      ...emptyTherapistDraft,
      display_name: displayName,
      email: profileEmail,
      phone: profilePhone,
    })
    setFormOpen(true)
    setError('')
  }

  const openEdit = (therapist: SavedTherapist) => {
    setEditingId(therapist.id)
    setDraft({
      display_name: therapist.display_name,
      email: therapist.billing_email ?? '',
      phone: therapist.billing_phone ?? '',
      profession: therapist.profession ?? '',
      qualifications: therapist.qualifications ?? '',
      practice_number: therapist.practice_number ?? '',
    })
    setFormOpen(true)
    setError('')
  }

  const saveTherapist = async () => {
    const client = onboardingClient()
    if (!client || !tenantId) return
    const name = draft.display_name.trim()
    if (!name) {
      setError('Enter a display name.')
      return
    }
    const email = draft.email.trim()
    const existing = therapists.find((therapist) => therapist.id === editingId)
    const linkSelf = Boolean(profileId) && (
      (profileEmail && email.toLowerCase() === profileEmail.toLowerCase())
      || (!email && name === displayName)
    )
    setSaving(true)
    setError('')
    const payload = {
      display_name: name,
      profession: draft.profession.trim() || null,
      qualifications: draft.qualifications.trim() || null,
      practice_number: draft.practice_number.trim() || null,
      billing_email: email || null,
      billing_phone: draft.phone.trim() || null,
      is_active: true,
      user_id: linkSelf ? profileId : existing?.user_id ?? null,
    }
    const result = editingId
      ? await client.from('therapist_profiles').update(payload).eq('id', editingId).eq('tenant_id', tenantId)
      : await client.from('therapist_profiles').insert({ ...payload, tenant_id: tenantId })
    setSaving(false)
    if (result.error) {
      setError(result.error.message)
      return
    }
    await loadTherapists()
    setFormOpen(false)
    setEditingId('')
    setDraft(emptyTherapistDraft)
  }

  const removeTherapist = async (therapistId: string) => {
    const client = onboardingClient()
    if (!client || !tenantId) return
    setSaving(true)
    setError('')
    const { error: removeError } = await client
      .from('therapist_profiles')
      .update({ deleted_at: new Date().toISOString(), is_active: false })
      .eq('id', therapistId)
      .eq('tenant_id', tenantId)
    setSaving(false)
    if (removeError) {
      setError(removeError.message)
      return
    }
    await loadTherapists()
    if (editingId === therapistId) {
      setFormOpen(false)
      setEditingId('')
      setDraft(emptyTherapistDraft)
    }
  }

  return (
    <div className="setup-services">
      <h2>Therapists</h2>
      <p>Add the therapists who see patients. You can skip this and add them later. Prices come from the price list.</p>
      <button type="button" onClick={openCreate}>+ Add therapist</button>
      {formOpen && (
        <div className="setup-service-form">
          <label><span>Display name *</span><input value={draft.display_name} onChange={(event) => setDraft((current) => ({ ...current, display_name: event.target.value }))} /></label>
          <label><span>Email</span><input type="email" value={draft.email} onChange={(event) => setDraft((current) => ({ ...current, email: event.target.value }))} /></label>
          <label><span>Phone</span><input value={draft.phone} onChange={(event) => setDraft((current) => ({ ...current, phone: event.target.value }))} /></label>
          <label><span>Profession</span><input value={draft.profession} onChange={(event) => setDraft((current) => ({ ...current, profession: event.target.value }))} /></label>
          <label><span>Qualifications</span><input value={draft.qualifications} onChange={(event) => setDraft((current) => ({ ...current, qualifications: event.target.value }))} /></label>
          <label><span>Practice number</span><input value={draft.practice_number} onChange={(event) => setDraft((current) => ({ ...current, practice_number: event.target.value }))} /></label>
          <div className="setup-service-form-actions">
            <button type="button" disabled={saving} onClick={() => void saveTherapist()}>{saving ? 'Saving…' : editingId ? 'Save therapist' : 'Add therapist'}</button>
            <button type="button" className="setup-secondary-button" onClick={() => { setFormOpen(false); setEditingId(''); setDraft(emptyTherapistDraft) }}>Cancel</button>
          </div>
        </div>
      )}
      {therapists.length > 0 && (
        <ul className="setup-service-list">
          {therapists.map((therapist) => (
            <li key={therapist.id}>
              <div>
                <strong>{therapist.display_name}</strong>
                <span>
                  {[therapist.profession, therapist.practice_number, therapist.billing_email, therapist.billing_phone]
                    .filter(Boolean)
                    .join(' · ') || 'No extra details yet'}
                </span>
              </div>
              <div className="setup-service-row-actions">
                <button type="button" className="setup-secondary-button" onClick={() => openEdit(therapist)}>Edit</button>
                <button type="button" className="setup-secondary-button" disabled={saving} onClick={() => void removeTherapist(therapist.id)}>Remove</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="onboarding-error">{error}</p>}
      <button type="button" onClick={() => void onDone()}>{therapists.length > 0 ? 'Continue' : 'Skip for now'}</button>
    </div>
  )
}

function StaffStep({ onDone }: { onDone: () => Promise<void> }) {
  const [email, setEmail] = useState('')
  const [fullName, setFullName] = useState('')
  const [role, setRole] = useState('receptionist')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const invite = async (event: FormEvent) => {
    event.preventDefault()
    const client = onboardingClient()
    if (!client) return
    const { error: inviteError } = await client.rpc('create_practice_staff_invite', {
      email_input: email,
      full_name_input: fullName,
      role_input: role,
    })
    if (inviteError) {
      setError(inviteError.message)
      return
    }
    setMessage('Staff invite queued. They will receive a link to choose a password.')
    setEmail('')
    setFullName('')
  }

  return (
    <div>
      <h2>Staff invites</h2>
      <p>Invite reception, finance, therapists, or another admin. You can also do this later.</p>
      <form onSubmit={(event) => void invite(event)}>
        <label><span>Full name</span><input value={fullName} onChange={(event) => setFullName(event.target.value)} /></label>
        <label><span>Email</span><input type="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
        <label>
          <span>Role</span>
          <select value={role} onChange={(event) => setRole(event.target.value)}>
            <option value="admin">Admin</option>
            <option value="therapist">Therapist</option>
            <option value="receptionist">Receptionist</option>
            <option value="finance">Finance</option>
          </select>
        </label>
        <button type="submit">Send invite</button>
      </form>
      {message && <p>{message}</p>}
      {error && <p className="onboarding-error">{error}</p>}
      <button type="button" onClick={() => void onDone()}>Finish setup</button>
    </div>
  )
}

export function PracticeVatSettings() {
  const [registered, setRegistered] = useState(false)
  const [percentage, setPercentage] = useState('15')
  const [message, setMessage] = useState('')

  useEffect(() => {
    const client = onboardingClient()
    if (!client) return
    void client.from('billing_settings').select('vat_registered, vat_percentage, vat_configured_at').is('deleted_at', null).limit(1).maybeSingle().then(({ data }) => {
      if (!data?.vat_configured_at) return
      setRegistered(Boolean(data.vat_registered))
      setPercentage(String(data.vat_percentage ?? 15))
    })
  }, [])

  const save = async (event: FormEvent) => {
    event.preventDefault()
    const client = onboardingClient()
    if (!client) return
    const { error } = await client.rpc('save_practice_vat_setting', {
      vat_registered_input: registered,
      vat_percentage_input: registered ? Number(percentage) : 0,
    })
    setMessage(error ? error.message : 'VAT setting saved.')
  }

  return (
    <form className="onboarding-inline" onSubmit={(event) => void save(event)}>
      <h3>VAT</h3>
      <label className="onboarding-check"><input type="checkbox" checked={registered} onChange={(event) => setRegistered(event.target.checked)} /> VAT registered</label>
      {registered && <label><span>VAT percentage</span><input value={percentage} onChange={(event) => setPercentage(event.target.value)} /></label>}
      <button type="submit">Save VAT</button>
      {message && <p>{message}</p>}
    </form>
  )
}

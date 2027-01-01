import { useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '../auth/AuthContext'
import { PasswordInput } from '../components/PasswordInput'
import { onboardingClient, type SetupChecklist } from '../lib/onboardingClient'
import { autoMatchHeaders, downloadPriceTemplate, parseCsv, previewPriceRows, type PriceImportField, type PriceImportRow } from '../lib/priceListImport'
import { uploadDocumentFile } from '../lib/storageDocuments'
import { InvoiceBrandPreview } from './PracticeBranding'
import readXlsxFile from 'read-excel-file/browser'

const FIXED_LOGO_POSITION = 'top_left'

export function PracticeSetupChecklist({ onFinished }: { onFinished: () => void }) {
  const { activeTenant, profile } = useAuth()
  const [checklist, setChecklist] = useState<SetupChecklist | null>(null)
  const [step, setStep] = useState<'branding' | 'banking' | 'vat' | 'prices' | 'therapist' | 'staff'>('branding')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const refresh = async () => {
    const client = onboardingClient()
    if (!client) return
    const { data, error: loadError } = await client.rpc('get_practice_setup_checklist')
    if (loadError) {
      setError(loadError.message)
      return
    }
    const next = data as SetupChecklist
    setChecklist(next)
    if (!next.required) onFinished()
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

  return (
    <main className="onboarding-shell setup-shell">
      <section className={`onboarding-card setup-card${step === 'branding' ? ' setup-card-branding' : ''}`}>
        <img src="/assets/Allidesk_Main_Logo%20copy.png" alt="AlliDesk" />
        <p>First login</p>
        <h1>Set up {activeTenant?.practice_name || 'your practice'}</h1>
        <p>Branding, banking, VAT, and services must be saved before the practice can run. Therapists and staff can wait.</p>
        <ol className="setup-steps">
          <li className={checklist.branding_saved ? 'done' : ''}>Branding</li>
          <li className={checklist.banking_saved ? 'done' : ''}>Banking</li>
          <li className={checklist.vat_saved ? 'done' : ''}>VAT</li>
          <li className={checklist.prices_ready ? 'done' : ''}>Services and prices</li>
          <li className={checklist.therapist_done ? 'done' : ''}>Therapists</li>
          <li className={checklist.staff_done ? 'done' : ''}>Staff</li>
        </ol>
        {error && <p className="onboarding-error">{error}</p>}
        {step === 'branding' && <BrandingStep tenantId={activeTenant?.id ?? ''} onSaved={async () => { if (await mark('branding')) setStep('banking') }} />}
        {step === 'banking' && <BankingStep tenantId={activeTenant?.id ?? ''} onSaved={async () => { if (await mark('banking')) setStep('vat') }} />}
        {step === 'vat' && <VatStep onSaved={async () => { if (await mark('vat')) setStep('prices') }} />}
        {step === 'prices' && <PricesStep tenantId={activeTenant?.id ?? ''} onSaved={async () => { if (await mark('prices')) setStep('therapist') }} />}
        {step === 'therapist' && (
          <TherapistStep
            tenantId={activeTenant?.id ?? ''}
            displayName={[profile?.first_name, profile?.last_name].filter(Boolean).join(' ') || profile?.email || 'Therapist'}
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
        <div className="setup-nav">
          {checklist.branding_saved && step !== 'branding' && <button type="button" onClick={() => setStep('branding')}>Branding</button>}
          {checklist.banking_saved && step !== 'banking' && <button type="button" onClick={() => setStep('banking')}>Banking</button>}
          {checklist.vat_saved && step !== 'vat' && <button type="button" onClick={() => setStep('vat')}>VAT</button>}
          {checklist.prices_ready && step !== 'prices' && <button type="button" onClick={() => setStep('prices')}>Prices</button>}
          {checklist.musts_done && checklist.therapist_done && (
            <button type="button" disabled={saving} onClick={() => void (async () => {
              setSaving(true)
              if (await mark('finish')) onFinished()
              setSaving(false)
            })()}>Finish setup</button>
          )}
        </div>
      </section>
    </main>
  )
}

function BrandingStep({ tenantId, onSaved }: { tenantId: string; onSaved: () => Promise<void> }) {
  const { activeTenant } = useAuth()
  const [primaryColour, setPrimaryColour] = useState('#281878')
  const [secondaryColour, setSecondaryColour] = useState('#FCEFE8')
  const [accentColour, setAccentColour] = useState('#FC844C')
  const [logoFile, setLogoFile] = useState<File | null>(null)
  const [logoPreviewUrl, setLogoPreviewUrl] = useState('')
  const [existingLogoUrl, setExistingLogoUrl] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const displayName = activeTenant?.practice_name || 'Your practice'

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
    if (!logoFile) {
      setLogoPreviewUrl('')
      return
    }
    const objectUrl = URL.createObjectURL(logoFile)
    setLogoPreviewUrl(objectUrl)
    return () => URL.revokeObjectURL(objectUrl)
  }, [logoFile])

  const save = async (event: FormEvent) => {
    event.preventDefault()
    const client = onboardingClient()
    if (!client || !tenantId) return
    setSaving(true)
    setError('')
    try {
      let logoUrl = existingLogoUrl
      if (logoFile) {
        const uploaded = await uploadDocumentFile(client as never, {
          tenantId,
          bucketId: 'practice-assets',
          patientId: null,
          practiceBrandingId: null,
          documentCategory: 'practice_logo',
          file: logoFile,
          sharingScope: 'practice',
          metadata: { source: 'practice_onboarding' },
        })
        logoUrl = uploaded.object_path
      }
      const existing = await client.from('practice_branding').select('id').eq('tenant_id', tenantId).is('deleted_at', null).maybeSingle()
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
        ? await client.from('practice_branding').update(payload).eq('id', existing.data.id)
        : await client.from('practice_branding').insert(payload)
      if (result.error) throw new Error(result.error.message)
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
      <label><span>Logo</span><input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => setLogoFile(event.target.files?.[0] ?? null)} /></label>
      <div className="setup-branding-colours">
        <label><span>Primary colour</span><input type="color" value={primaryColour} onChange={(event) => setPrimaryColour(event.target.value)} /></label>
        <label><span>Secondary colour</span><input type="color" value={secondaryColour} onChange={(event) => setSecondaryColour(event.target.value)} /></label>
        <label><span>Accent colour</span><input type="color" value={accentColour} onChange={(event) => setAccentColour(event.target.value)} /></label>
      </div>
      <div className="setup-branding-preview">
        <InvoiceBrandPreview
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
      <button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save branding'}</button>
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

function VatStep({ onSaved }: { onSaved: () => Promise<void> }) {
  const [registered, setRegistered] = useState(false)
  const [percentage, setPercentage] = useState('15')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const save = async (event: FormEvent) => {
    event.preventDefault()
    const client = onboardingClient()
    if (!client) return
    setSaving(true)
    const { error: saveError } = await client.rpc('save_practice_vat_setting', {
      vat_registered_input: registered,
      vat_percentage_input: registered ? Number(percentage) : 0,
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
      <label className="onboarding-check"><input type="checkbox" checked={registered} onChange={(event) => setRegistered(event.target.checked)} /> This practice is VAT registered</label>
      {registered && <label><span>VAT percentage</span><input value={percentage} onChange={(event) => setPercentage(event.target.value)} /></label>}
      {error && <p className="onboarding-error">{error}</p>}
      <button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save VAT'}</button>
    </form>
  )
}

function PricesStep({ tenantId, onSaved }: { tenantId: string; onSaved: () => Promise<void> }) {
  const [listName, setListName] = useState('Practice rates')
  const [headers, setHeaders] = useState<string[]>([])
  const [table, setTable] = useState<string[][]>([])
  const [mapping, setMapping] = useState<Partial<Record<PriceImportField, number>>>({})
  const [rows, setRows] = useState<PriceImportRow[]>([])
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const applyTable = (nextTable: string[][]) => {
    const nextHeaders = nextTable[0] ?? []
    const nextMapping = autoMatchHeaders(nextHeaders)
    setHeaders(nextHeaders)
    setTable(nextTable)
    setMapping(nextMapping)
    setRows(previewPriceRows(nextTable, nextMapping))
  }

  const onFile = async (file: File | null) => {
    if (!file) return
    setError('')
    const lower = file.name.toLowerCase()
    if (lower.endsWith('.csv')) {
      applyTable(parseCsv(await file.text()))
      return
    }
    if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
      const sheets = await readXlsxFile(file)
      const sheet = sheets[0]?.data ?? []
      applyTable(sheet.map((row) => row.map((cell) => cell == null ? '' : String(cell))))
      return
    }
    setError('Upload an Excel or CSV file only.')
  }

  const save = async () => {
    const client = onboardingClient()
    if (!client || !tenantId) return
    const goodRows = rows.filter((row) => row.problems.length === 0)
    if (!goodRows.length) {
      setError('Add at least one valid service before saving.')
      return
    }
    setSaving(true)
    setError('')
    const created = await client.from('price_lists').insert({
      tenant_id: tenantId,
      name: listName.trim() || 'Practice rates',
      is_default: true,
      is_active: true,
    }).select('id').single()
    if (created.error || !created.data) {
      setSaving(false)
      setError(created.error?.message || 'The price list could not be saved.')
      return
    }
    const inserted = await client.from('price_list_items').insert(goodRows.map((row) => ({
      tenant_id: tenantId,
      price_list_id: created.data.id,
      procedure_name: row.procedure_name,
      procedure_code: row.procedure_code || null,
      price: Number(row.price),
      duration_minutes: row.duration_minutes ? Number(row.duration_minutes) : null,
      is_active: true,
    })))
    setSaving(false)
    if (inserted.error) {
      setError(inserted.error.message)
      return
    }
    await onSaved()
  }

  return (
    <div>
      <h2>Services and prices</h2>
      <p>Bookings stay locked until an active price list has at least one item. Import Excel or CSV only.</p>
      <button type="button" onClick={downloadPriceTemplate}>Download template</button>
      <label><span>Price list name</span><input value={listName} onChange={(event) => setListName(event.target.value)} /></label>
      <label><span>Excel or CSV</span><input type="file" accept=".csv,.xlsx,.xls,text/csv" onChange={(event) => void onFile(event.target.files?.[0] ?? null)} /></label>
      {headers.length > 0 && (
        <div className="onboarding-grid">
          {(['procedure_name', 'procedure_code', 'price', 'duration_minutes'] as PriceImportField[]).map((field) => (
            <label key={field}>
              <span>{field.replaceAll('_', ' ')}</span>
              <select
                value={mapping[field] ?? ''}
                onChange={(event) => {
                  const next = { ...mapping, [field]: event.target.value === '' ? undefined : Number(event.target.value) }
                  setMapping(next)
                  setRows(previewPriceRows(table, next))
                }}
              >
                <option value="">Not mapped</option>
                {headers.map((header, index) => <option key={`${header}-${index}`} value={index}>{header || `Column ${index + 1}`}</option>)}
              </select>
            </label>
          ))}
        </div>
      )}
      {rows.length > 0 && (
        <table className="onboarding-preview">
          <thead><tr><th>Row</th><th>Service</th><th>Code</th><th>Price</th><th>Minutes</th><th>Check</th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.rowNumber} className={row.problems.length ? 'bad' : ''}>
                <td>{row.rowNumber}</td>
                <td>{row.procedure_name}</td>
                <td>{row.procedure_code}</td>
                <td>{row.price}</td>
                <td>{row.duration_minutes}</td>
                <td>{row.problems.join(', ') || 'Ready'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {error && <p className="onboarding-error">{error}</p>}
      <button type="button" disabled={saving} onClick={() => void save()}>{saving ? 'Saving…' : 'Save price list'}</button>
    </div>
  )
}

function TherapistStep({ tenantId, displayName, profileId, onDone }: { tenantId: string; displayName: string; profileId: string; onDone: () => Promise<void> }) {
  const [alsoTherapist, setAlsoTherapist] = useState<'yes' | 'no' | ''>('')
  const [error, setError] = useState('')

  const save = async () => {
    const client = onboardingClient()
    if (!client || !tenantId) return
    if (alsoTherapist === 'yes') {
      const existing = await client.from('therapist_profiles').select('id').eq('tenant_id', tenantId).eq('user_id', profileId).is('deleted_at', null).maybeSingle()
      if (!existing.data) {
        const inserted = await client.from('therapist_profiles').insert({
          tenant_id: tenantId,
          user_id: profileId,
          display_name: displayName,
          is_active: true,
        })
        if (inserted.error) {
          setError(inserted.error.message)
          return
        }
      }
    }
    await onDone()
  }

  return (
    <div>
      <h2>Therapists</h2>
      <p>Are you also a therapist? Pricing comes from the price list, so there is no default rate here.</p>
      <label className="onboarding-check"><input type="radio" name="also-therapist" checked={alsoTherapist === 'yes'} onChange={() => setAlsoTherapist('yes')} /> Yes, I also see patients</label>
      <label className="onboarding-check"><input type="radio" name="also-therapist" checked={alsoTherapist === 'no'} onChange={() => setAlsoTherapist('no')} /> No</label>
      {error && <p className="onboarding-error">{error}</p>}
      <button type="button" disabled={!alsoTherapist} onClick={() => void save()}>Continue</button>
      <button type="button" onClick={() => void onDone()}>Skip for now</button>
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
    void client.from('billing_settings').select('vat_registered, vat_percentage').is('deleted_at', null).limit(1).maybeSingle().then(({ data }) => {
      if (!data) return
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

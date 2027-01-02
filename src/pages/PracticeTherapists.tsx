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
import { TherapistCalendarColourDot, TherapistCalendarColourPicker } from '../components/TherapistCalendarColourPicker'
import {
  calendarColourName,
  normalizeCalendarColour,
  pickLeastUsedCalendarColour,
} from '../lib/therapistCalendarColour'

type TherapistProfileRow = Database['public']['Tables']['therapist_profiles']['Row']
type TherapistProfileInsert = Database['public']['Tables']['therapist_profiles']['Insert']
type TherapistProfileUpdate = Database['public']['Tables']['therapist_profiles']['Update']
type ProfessionalRegistrationRow = Database['public']['Tables']['professional_registrations']['Row']
type ProfessionalRegistrationInsert = Database['public']['Tables']['professional_registrations']['Insert']
type ProfessionalRegistrationUpdate = Database['public']['Tables']['professional_registrations']['Update']

type TenantUserOption = {
  profile_id: string
  role: string
  label: string
}

type TherapistProfileFormState = {
  display_name: string
  user_id: string
  profession: string
  qualifications: string
  bio: string
  practice_number: string
  billing_name: string
  billing_email: string
  billing_phone: string
  calendar_color: string
  is_active: boolean
  bank_account_holder: string
  bank_name: string
  bank_account_number: string
  bank_branch_code: string
  bank_account_type: string
}

type TherapistBankForm = Pick<TherapistProfileFormState, 'bank_account_holder' | 'bank_name' | 'bank_account_number' | 'bank_branch_code' | 'bank_account_type'>

type RegistrationFormState = {
  registration_body: string
  registration_number: string
  registration_type: string
  country: string
  valid_from: string
  valid_until: string
  is_primary: boolean
  is_active: boolean
}

const emptyTherapistForm: TherapistProfileFormState = {
  display_name: '',
  user_id: '',
  profession: '',
  qualifications: '',
  bio: '',
  practice_number: '',
  billing_name: '',
  billing_email: '',
  billing_phone: '',
  calendar_color: '#221672',
  is_active: true,
  bank_account_holder: '',
  bank_name: '',
  bank_account_number: '',
  bank_branch_code: '',
  bank_account_type: '',
}

const emptyRegistrationForm: RegistrationFormState = {
  registration_body: 'HPCSA',
  registration_number: '',
  registration_type: '',
  country: 'South Africa',
  valid_from: '',
  valid_until: '',
  is_primary: false,
  is_active: true,
}

const countryOptions = ['South Africa', 'Namibia', 'Botswana', 'Zimbabwe', 'United Kingdom', 'United States']
const registrationBodyOptions = ['HPCSA', 'SACSSP', 'AHPCSA', 'BHF', 'Other']

function emptyToNull(value: string) {
  const trimmedValue = value.trim()
  return trimmedValue.length > 0 ? trimmedValue : null
}

function formFromTherapist(therapist: TherapistProfileRow | null): TherapistProfileFormState {
  if (!therapist) return emptyTherapistForm

  return {
    display_name: therapist.display_name,
    user_id: therapist.user_id ?? '',
    profession: therapist.profession ?? '',
    qualifications: therapist.qualifications ?? '',
    bio: therapist.bio ?? '',
    practice_number: therapist.practice_number ?? '',
    billing_name: therapist.billing_name ?? '',
    billing_email: therapist.billing_email ?? '',
    billing_phone: therapist.billing_phone ?? '',
    calendar_color: normalizeCalendarColour(therapist.calendar_color) ?? '#221672',
    is_active: therapist.is_active,
    bank_account_holder: '',
    bank_name: '',
    bank_account_number: '',
    bank_branch_code: '',
    bank_account_type: '',
  }
}

function bankFieldsFromAccount(account: { account_holder: string; bank_name: string; account_number: string; branch_code: string | null; account_type: string | null } | null): TherapistBankForm {
  return {
    bank_account_holder: account?.account_holder ?? '',
    bank_name: account?.bank_name ?? '',
    bank_account_number: account?.account_number ?? '',
    bank_branch_code: account?.branch_code ?? '',
    bank_account_type: account?.account_type ?? '',
  }
}

function formFromRegistration(registration: ProfessionalRegistrationRow | null): RegistrationFormState {
  if (!registration) return emptyRegistrationForm

  return {
    registration_body: registration.registration_body,
    registration_number: registration.registration_number,
    registration_type: registration.registration_type ?? '',
    country: registration.country,
    valid_from: registration.valid_from ?? '',
    valid_until: registration.valid_until ?? '',
    is_primary: registration.is_primary,
    is_active: registration.is_active,
  }
}

function toTherapistPayload(formState: TherapistProfileFormState): Omit<TherapistProfileInsert, 'tenant_id'> {
  return {
    display_name: formState.display_name.trim(),
    user_id: formState.user_id || null,
    profession: emptyToNull(formState.profession),
    qualifications: emptyToNull(formState.qualifications),
    bio: emptyToNull(formState.bio),
    practice_number: emptyToNull(formState.practice_number),
    billing_name: emptyToNull(formState.billing_name),
    billing_email: emptyToNull(formState.billing_email),
    billing_phone: emptyToNull(formState.billing_phone),
    calendar_color: normalizeCalendarColour(formState.calendar_color) ?? undefined,
    is_active: formState.is_active,
  }
}

function toRegistrationPayload(formState: RegistrationFormState, therapistProfileId: string): Omit<ProfessionalRegistrationInsert, 'tenant_id'> {
  return {
    therapist_profile_id: therapistProfileId,
    registration_body: formState.registration_body.trim(),
    registration_number: formState.registration_number.trim(),
    registration_type: emptyToNull(formState.registration_type),
    country: formState.country,
    valid_from: formState.valid_from || null,
    valid_until: formState.valid_until || null,
    is_primary: formState.is_primary,
    is_active: formState.is_active,
  }
}

function roleLabel(role: string) {
  if (role === 'admin') return 'Admin'
  if (role === 'therapist') return 'Therapist'
  if (role === 'receptionist') return 'Receptionist'
  if (role === 'finance') return 'Finance'
  return role
}

function linkedPersonLabel(profile: { first_name?: string | null; last_name?: string | null; email?: string | null } | null, role: string) {
  const name = [profile?.first_name, profile?.last_name].filter(Boolean).join(' ').trim()
  const parts = [name || null, profile?.email || null, roleLabel(role)].filter(Boolean)
  return parts.length > 0 ? parts.join(' · ') : 'Linked'
}

export function PracticeTherapistsPage() {
  const { activeTenant } = useAuth()
  const authorization = useAuthorization()
  const canEditTherapists = authorization.hasPermission('tenant.practice.configure')
  const canLoadTenantUsers = authorization.hasPermission('tenant.users.manage')
  const [therapists, setTherapists] = useState<TherapistProfileRow[]>([])
  const [registrations, setRegistrations] = useState<ProfessionalRegistrationRow[]>([])
  const [tenantUserOptions, setTenantUserOptions] = useState<TenantUserOption[]>([])
  const [selectedTherapistId, setSelectedTherapistId] = useState<string | null>(null)
  const [selectedRegistrationId, setSelectedRegistrationId] = useState<string | null>(null)
  const [therapistForm, setTherapistForm] = useState<TherapistProfileFormState>(emptyTherapistForm)
  const [registrationForm, setRegistrationForm] = useState<RegistrationFormState>(emptyRegistrationForm)
  const [loading, setLoading] = useState(true)
  const [savingTherapist, setSavingTherapist] = useState(false)
  const [savingRegistration, setSavingRegistration] = useState(false)
  const [isCreatingTherapist, setIsCreatingTherapist] = useState(false)
  const [isCreatingRegistration, setIsCreatingRegistration] = useState(false)
  const [isTherapistEditing, setIsTherapistEditing] = useState(true)
  const [isRegistrationEditing, setIsRegistrationEditing] = useState(true)
  const [loadError, setLoadError] = useState('')

  const selectedTherapist = useMemo(
    () => therapists.find((therapist) => therapist.id === selectedTherapistId) ?? null,
    [therapists, selectedTherapistId],
  )
  const selectedRegistration = useMemo(
    () => registrations.find((registration) => registration.id === selectedRegistrationId) ?? null,
    [registrations, selectedRegistrationId],
  )
  const selectedTherapistRegistrations = useMemo(
    () => registrations.filter((registration) => registration.therapist_profile_id === selectedTherapistId),
    [registrations, selectedTherapistId],
  )
  const showTherapistFields = isCreatingTherapist || isTherapistEditing
  const showRegistrationFields = isCreatingRegistration || isRegistrationEditing
  const isTherapistReadOnly = !canEditTherapists || savingTherapist || (!isCreatingTherapist && !isTherapistEditing)
  const isRegistrationReadOnly = !canEditTherapists || savingRegistration || !selectedTherapistId || (!isCreatingRegistration && !isRegistrationEditing)
  const linkedUserLabel = useMemo(() => {
    if (!therapistForm.user_id) return 'Not linked'
    return tenantUserOptions.find((option) => option.profile_id === therapistForm.user_id)?.label ?? 'Linked'
  }, [tenantUserOptions, therapistForm.user_id])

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

    async function loadTherapistData() {
      setLoading(true)
      setLoadError('')

      const therapistResult = await supabaseClient
        .from('therapist_profiles')
        .select(`
          id,
          tenant_id,
          user_id,
          display_name,
          profession,
          qualifications,
          bio,
          practice_number,
          billing_name,
          billing_email,
          billing_phone,
          calendar_color,
          is_active,
          metadata,
          deleted_at,
          created_at,
          updated_at
        `)
        .eq('tenant_id', tenantId)
        .is('deleted_at', null)
        .order('display_name', { ascending: true })

      if (!isMounted) return

      if (therapistResult.error) {
        setLoadError(therapistResult.error.message)
        setTherapists([])
        setRegistrations([])
        setLoading(false)
        return
      }

      const registrationResult = await supabaseClient
        .from('professional_registrations')
        .select(`
          id,
          tenant_id,
          therapist_profile_id,
          registration_body,
          registration_number,
          registration_type,
          country,
          valid_from,
          valid_until,
          is_primary,
          is_active,
          metadata,
          deleted_at,
          created_at,
          updated_at
        `)
        .eq('tenant_id', tenantId)
        .is('deleted_at', null)
        .order('is_primary', { ascending: false })
        .order('registration_body', { ascending: true })

      if (!isMounted) return

      if (registrationResult.error) {
        setLoadError(registrationResult.error.message)
        setTherapists((therapistResult.data ?? []) as TherapistProfileRow[])
        setRegistrations([])
        setLoading(false)
        return
      }

      let nextTenantUserOptions: TenantUserOption[] = []

      if (canLoadTenantUsers) {
        const tenantUsersResult = await supabaseClient
          .from('tenant_users')
          .select('profile_id, role, profile:profiles(first_name, last_name, email)')
          .eq('tenant_id', tenantId)
          .eq('is_active', true)
          .is('deleted_at', null)

        if (isMounted && !tenantUsersResult.error) {
          nextTenantUserOptions = (tenantUsersResult.data ?? []).map((tenantUser) => {
            const profile = Array.isArray(tenantUser.profile) ? tenantUser.profile[0] : tenantUser.profile
            return {
              profile_id: tenantUser.profile_id,
              role: tenantUser.role,
              label: linkedPersonLabel(profile ?? null, tenantUser.role),
            }
          })
        }
      }

      if (!isMounted) return

      setTherapists((therapistResult.data ?? []) as TherapistProfileRow[])
      setRegistrations((registrationResult.data ?? []) as ProfessionalRegistrationRow[])
      setTenantUserOptions(nextTenantUserOptions)
      setSelectedTherapistId(null)
      setSelectedRegistrationId(null)
      setTherapistForm(emptyTherapistForm)
      setRegistrationForm(emptyRegistrationForm)
      setIsCreatingTherapist(false)
      setIsCreatingRegistration(false)
      setIsTherapistEditing(false)
      setIsRegistrationEditing(false)
      setLoading(false)
    }

    loadTherapistData()

    return () => {
      isMounted = false
    }
  }, [activeTenant?.id, canLoadTenantUsers])

  const updateTherapistField = <Field extends keyof TherapistProfileFormState>(field: Field, value: TherapistProfileFormState[Field]) => {
    setTherapistForm((currentFormState) => ({ ...currentFormState, [field]: value }))
  }

  const updateRegistrationField = <Field extends keyof RegistrationFormState>(field: Field, value: RegistrationFormState[Field]) => {
    setRegistrationForm((currentFormState) => ({ ...currentFormState, [field]: value }))
  }

  const startCreateTherapist = () => {
    setSelectedTherapistId(null)
    setSelectedRegistrationId(null)
    setTherapistForm({
      ...emptyTherapistForm,
      calendar_color: pickLeastUsedCalendarColour(therapists.map((therapist) => therapist.calendar_color)),
    })
    setRegistrationForm(emptyRegistrationForm)
    setIsCreatingTherapist(true)
    setIsCreatingRegistration(false)
    setIsTherapistEditing(true)
    setIsRegistrationEditing(false)
  }

  const loadTherapistBank = async (therapistId: string) => {
    if (!activeTenant?.id || !supabase) return
    const { data } = await supabase
      .from('bank_accounts')
      .select('id, account_holder, bank_name, account_number, branch_code, account_type')
      .eq('tenant_id', activeTenant.id)
      .eq('owner_type', 'therapist')
      .eq('owner_id', therapistId)
      .eq('is_active', true)
      .is('deleted_at', null)
      .order('is_default', { ascending: false })
      .limit(1)
      .maybeSingle()
    setTherapistForm((current) => ({ ...current, ...bankFieldsFromAccount(data) }))
  }

  const saveTherapistBank = async (therapistId: string) => {
    if (!activeTenant?.id || !supabase) return
    const holder = therapistForm.bank_account_holder.trim()
    const bankName = therapistForm.bank_name.trim()
    const accountNumber = therapistForm.bank_account_number.trim()
    const existing = await supabase
      .from('bank_accounts')
      .select('id')
      .eq('tenant_id', activeTenant.id)
      .eq('owner_type', 'therapist')
      .eq('owner_id', therapistId)
      .is('deleted_at', null)
      .limit(1)
      .maybeSingle()

    if (!holder && !bankName && !accountNumber) {
      if (existing.data?.id) {
        await supabase.from('bank_accounts').update({ is_active: false, deleted_at: new Date().toISOString() }).eq('id', existing.data.id)
      }
      return
    }

    const payload = {
      tenant_id: activeTenant.id,
      owner_type: 'therapist',
      owner_id: therapistId,
      account_holder: holder || therapistForm.display_name,
      bank_name: bankName,
      account_number: accountNumber,
      branch_code: therapistForm.bank_branch_code.trim() || null,
      account_type: therapistForm.bank_account_type.trim() || null,
      is_default: true,
      is_active: true,
    }

    if (existing.data?.id) {
      await supabase.from('bank_accounts').update(payload).eq('id', existing.data.id)
    } else {
      await supabase.from('bank_accounts').insert(payload)
    }
  }

  const viewTherapist = (therapist: TherapistProfileRow) => {
    setSelectedTherapistId(therapist.id)
    setSelectedRegistrationId(null)
    setTherapistForm(formFromTherapist(therapist))
    void loadTherapistBank(therapist.id)
    setRegistrationForm(emptyRegistrationForm)
    setIsCreatingTherapist(false)
    setIsCreatingRegistration(false)
    setIsTherapistEditing(false)
    setIsRegistrationEditing(false)
  }

  const startCreateRegistration = () => {
    setSelectedRegistrationId(null)
    setRegistrationForm(emptyRegistrationForm)
    setIsCreatingRegistration(true)
    setIsRegistrationEditing(true)
  }

  const viewRegistration = (registration: ProfessionalRegistrationRow) => {
    setSelectedRegistrationId(registration.id)
    setRegistrationForm(formFromRegistration(registration))
    setIsCreatingRegistration(false)
    setIsRegistrationEditing(false)
  }

  const saveTherapist = async () => {
    if (!activeTenant?.id || !supabase || !canEditTherapists) return

    if (!therapistForm.display_name.trim()) {
      showErrorNotice('Display name is required.')
      return
    }

    setSavingTherapist(true)

    const payload = toTherapistPayload(therapistForm)

    const result = selectedTherapist?.id
      ? await supabase
          .from('therapist_profiles')
          .update(payload satisfies TherapistProfileUpdate)
          .eq('id', selectedTherapist.id)
          .eq('tenant_id', activeTenant.id)
          .select()
          .single()
      : await supabase
          .from('therapist_profiles')
          .insert({ ...payload, tenant_id: activeTenant.id })
          .select()
          .single()

    if (result.error) {
      showErrorNotice(result.error.message)
      setSavingTherapist(false)
      return
    }

    const savedTherapist = result.data as TherapistProfileRow
    setTherapists((currentTherapists) => {
      const nextTherapists = selectedTherapist?.id
        ? currentTherapists.map((therapist) => (therapist.id === savedTherapist.id ? savedTherapist : therapist))
        : [...currentTherapists, savedTherapist]

      return nextTherapists.sort((a, b) => a.display_name.localeCompare(b.display_name))
    })
    setSelectedTherapistId(savedTherapist.id)
    await saveTherapistBank(savedTherapist.id)
    setTherapistForm({ ...formFromTherapist(savedTherapist), ...bankFieldsFromAccount({
      account_holder: therapistForm.bank_account_holder,
      bank_name: therapistForm.bank_name,
      account_number: therapistForm.bank_account_number,
      branch_code: therapistForm.bank_branch_code,
      account_type: therapistForm.bank_account_type,
    }) })
    showSuccessNotice(selectedTherapist?.id ? 'Therapist profile updated.' : 'Therapist profile created.')
    setIsCreatingTherapist(false)
    setIsTherapistEditing(false)
    setSavingTherapist(false)
  }

  const clearOtherPrimaryRegistrations = async (therapistProfileId: string, currentRegistrationId?: string) => {
    if (!activeTenant?.id || !supabase) return { error: null }

    let query = supabase
      .from('professional_registrations')
      .update({ is_primary: false })
      .eq('tenant_id', activeTenant.id)
      .eq('therapist_profile_id', therapistProfileId)
      .is('deleted_at', null)

    if (currentRegistrationId) {
      query = query.neq('id', currentRegistrationId)
    }

    return query
  }

  const saveRegistration = async () => {
    if (!activeTenant?.id || !supabase || !canEditTherapists || !selectedTherapistId) return

    if (!registrationForm.registration_body.trim() || !registrationForm.registration_number.trim()) {
      showErrorNotice('Registration body and registration number are required.')
      return
    }

    setSavingRegistration(true)

    if (registrationForm.is_primary) {
      const clearResult = await clearOtherPrimaryRegistrations(selectedTherapistId, selectedRegistration?.id)
      if (clearResult.error) {
        showErrorNotice(`Could not clear the previous primary registration: ${clearResult.error.message}`)
        setSavingRegistration(false)
        return
      }
    }

    const payload = toRegistrationPayload(registrationForm, selectedTherapistId)

    const result = selectedRegistration?.id
      ? await supabase
          .from('professional_registrations')
          .update(payload satisfies ProfessionalRegistrationUpdate)
          .eq('id', selectedRegistration.id)
          .eq('tenant_id', activeTenant.id)
          .select()
          .single()
      : await supabase
          .from('professional_registrations')
          .insert({ ...payload, tenant_id: activeTenant.id })
          .select()
          .single()

    if (result.error) {
      showErrorNotice(result.error.message)
      setSavingRegistration(false)
      return
    }

    const savedRegistration = result.data as ProfessionalRegistrationRow
    setRegistrations((currentRegistrations) => {
      const nextRegistrations = selectedRegistration?.id
        ? currentRegistrations.map((registration) =>
            registration.id === savedRegistration.id
              ? savedRegistration
              : registrationForm.is_primary && registration.therapist_profile_id === selectedTherapistId
                ? { ...registration, is_primary: false }
                : registration,
          )
        : [
            ...currentRegistrations.map((registration) =>
              registrationForm.is_primary && registration.therapist_profile_id === selectedTherapistId
                ? { ...registration, is_primary: false }
                : registration,
            ),
            savedRegistration,
          ]

      return nextRegistrations.sort((a, b) => Number(b.is_primary) - Number(a.is_primary) || a.registration_body.localeCompare(b.registration_body))
    })
    setSelectedRegistrationId(savedRegistration.id)
    setRegistrationForm(formFromRegistration(savedRegistration))
    showSuccessNotice(selectedRegistration?.id ? 'Professional registration updated.' : 'Professional registration created.')
    setIsCreatingRegistration(false)
    setIsRegistrationEditing(false)
    setSavingRegistration(false)
  }

  if (loading) {
    return <LoadingState title="Loading therapist profiles" description="Checking active tenant therapist profiles and registrations." />
  }

  if (loadError) {
    return (
      <ErrorState
        title="Therapist profiles unavailable"
        description={loadError}
        actions={!isSupabaseConfigured ? undefined : <Button variant="secondary" onClick={() => window.location.reload()}>Retry</Button>}
      />
    )
  }

  return (
    <div className="practice-therapists-page">
      <div className={`practice-locations-layout${!isCreatingTherapist && !selectedTherapist ? ' is-list-only' : ''}`}>
        <Card className="practice-locations-list-card">
          <div className="practice-locations-list-header">
            <div>
              <span>Therapist list</span>
              <h3>Therapists</h3>
            </div>
            {canEditTherapists && (
              <Button variant="secondary" onClick={startCreateTherapist}>
                Add Therapist
              </Button>
            )}
          </div>

          {therapists.length === 0 ? (
            <EmptyState title="No therapists yet" description="Create the first therapist profile for this tenant." />
          ) : (
            <div className="practice-location-cards">
              {therapists.map((therapist) => (
                <button
                  className={selectedTherapistId === therapist.id ? 'active' : ''}
                  type="button"
                  onClick={() => viewTherapist(therapist)}
                  key={therapist.id}
                >
                  <div>
                    <strong className="therapist-list-name">
                      <TherapistCalendarColourDot colour={therapist.calendar_color} />
                      {therapist.display_name}
                    </strong>
                    <span>{therapist.profession || 'No profession captured'}</span>
                  </div>
                  <div className="practice-location-card-badges">
                    <StatusBadge tone={therapist.is_active ? 'success' : 'neutral'}>
                      {therapist.is_active ? 'Active' : 'Inactive'}
                    </StatusBadge>
                  </div>
                </button>
              ))}
            </div>
          )}
        </Card>

        {(isCreatingTherapist || selectedTherapist) && <div className="practice-therapist-editor-stack">
          <Card className="practice-profile-form-card">
            <div className="practice-profile-form-header">
              <div>
                <span>{selectedTherapist ? (isTherapistEditing ? 'Edit therapist' : 'Saved therapist') : 'Create therapist'}</span>
                <h3>{selectedTherapist ? therapistForm.display_name : 'New therapist profile'}</h3>
              </div>
              {canEditTherapists && selectedTherapist && (
                <EditSaveControls
                  isEditing={isTherapistEditing}
                  isSaving={savingTherapist}
                  onEdit={() => setIsTherapistEditing(true)}
                  onSave={saveTherapist}
                  editLabel="Edit therapist profile"
                  saveLabel="Save therapist profile"
                />
              )}
              {canEditTherapists && !selectedTherapist && (
                <Button disabled={savingTherapist} onClick={saveTherapist}>
                  {savingTherapist ? 'Saving' : 'Save Therapist'}
                </Button>
              )}
            </div>

            <div className={`settings-form-grid practice-therapist-form${showTherapistFields ? '' : ' is-compact-saved'}`}>
              <EditableField label="Display name" isEditing={showTherapistFields} value={therapistForm.display_name}>
                <input value={therapistForm.display_name} disabled={isTherapistReadOnly} onChange={(event) => updateTherapistField('display_name', event.target.value)} />
              </EditableField>
              <EditableField label="Linked user / profile" isEditing={showTherapistFields} value={linkedUserLabel}>
                <select value={therapistForm.user_id} disabled={isTherapistReadOnly || tenantUserOptions.length === 0} onChange={(event) => updateTherapistField('user_id', event.target.value)}>
                  <option value="">{tenantUserOptions.length ? 'Not linked' : 'No tenant users available'}</option>
                  {tenantUserOptions.map((option) => (
                    <option value={option.profile_id} key={option.profile_id}>{option.label}</option>
                  ))}
                </select>
              </EditableField>
              <EditableField label="Profession" isEditing={showTherapistFields} value={therapistForm.profession}>
                <input value={therapistForm.profession} disabled={isTherapistReadOnly} onChange={(event) => updateTherapistField('profession', event.target.value)} />
              </EditableField>
              <EditableField label="Qualifications" isEditing={showTherapistFields} value={therapistForm.qualifications}>
                <input value={therapistForm.qualifications} disabled={isTherapistReadOnly} onChange={(event) => updateTherapistField('qualifications', event.target.value)} />
              </EditableField>
              <EditableField label="Practice number override" isEditing={showTherapistFields} value={therapistForm.practice_number}>
                <input value={therapistForm.practice_number} disabled={isTherapistReadOnly} onChange={(event) => updateTherapistField('practice_number', event.target.value)} placeholder="Leave blank to use the practice default" />
              </EditableField>
              <EditableField label="Status" isEditing={showTherapistFields} value={therapistForm.is_active ? 'Active' : 'Inactive'}>
                <select value={therapistForm.is_active ? 'active' : 'inactive'} disabled={isTherapistReadOnly} onChange={(event) => updateTherapistField('is_active', event.target.value === 'active')}>
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </EditableField>
              {showTherapistFields ? (
                <div className="wide-field therapist-calendar-colour-field">
                  <span>Calendar colour</span>
                  <TherapistCalendarColourPicker
                    value={therapistForm.calendar_color}
                    disabled={isTherapistReadOnly}
                    onChange={(hex) => updateTherapistField('calendar_color', hex)}
                  />
                </div>
              ) : (
                <div className="ui-readonly-field wide-field">
                  <span>Calendar colour</span>
                  <strong className="therapist-list-name">
                    <TherapistCalendarColourDot colour={therapistForm.calendar_color} />
                    {calendarColourName(therapistForm.calendar_color)}
                  </strong>
                </div>
              )}
              <EditableField label="Billing name" isEditing={showTherapistFields} value={therapistForm.billing_name}>
                <input value={therapistForm.billing_name} disabled={isTherapistReadOnly} onChange={(event) => updateTherapistField('billing_name', event.target.value)} />
              </EditableField>
              <EditableField label="Email" isEditing={showTherapistFields} value={therapistForm.billing_email}>
                <input type="email" value={therapistForm.billing_email} disabled={isTherapistReadOnly} onChange={(event) => updateTherapistField('billing_email', event.target.value)} />
              </EditableField>
              <EditableField label="Phone" isEditing={showTherapistFields} value={therapistForm.billing_phone}>
                <input value={therapistForm.billing_phone} disabled={isTherapistReadOnly} onChange={(event) => updateTherapistField('billing_phone', event.target.value)} />
              </EditableField>
              <EditableField className="wide-field" label="Bio" isEditing={showTherapistFields} value={therapistForm.bio}>
                <textarea value={therapistForm.bio} disabled={isTherapistReadOnly} onChange={(event) => updateTherapistField('bio', event.target.value)} />
              </EditableField>
              <div className="wide-field">
                <strong>Own bank account</strong>
                <p className="onboarding-hint">Turn this on later by entering the therapist bank details. They override the practice bank on invoices. Leave blank to keep practice banking.</p>
              </div>
              <EditableField label="Own account name" isEditing={showTherapistFields} value={therapistForm.bank_account_holder}>
                <input value={therapistForm.bank_account_holder} disabled={isTherapistReadOnly} onChange={(event) => updateTherapistField('bank_account_holder', event.target.value)} placeholder="Leave blank to use practice banking" />
              </EditableField>
              <EditableField label="Own bank" isEditing={showTherapistFields} value={therapistForm.bank_name}>
                <input value={therapistForm.bank_name} disabled={isTherapistReadOnly} onChange={(event) => updateTherapistField('bank_name', event.target.value)} />
              </EditableField>
              <EditableField label="Own account number" isEditing={showTherapistFields} value={therapistForm.bank_account_number}>
                <input value={therapistForm.bank_account_number} disabled={isTherapistReadOnly} onChange={(event) => updateTherapistField('bank_account_number', event.target.value)} />
              </EditableField>
              <EditableField label="Own branch code" isEditing={showTherapistFields} value={therapistForm.bank_branch_code}>
                <input value={therapistForm.bank_branch_code} disabled={isTherapistReadOnly} onChange={(event) => updateTherapistField('bank_branch_code', event.target.value)} />
              </EditableField>
              <EditableField label="Own account type" isEditing={showTherapistFields} value={therapistForm.bank_account_type}>
                <input value={therapistForm.bank_account_type} disabled={isTherapistReadOnly} onChange={(event) => updateTherapistField('bank_account_type', event.target.value)} />
              </EditableField>
            </div>
          </Card>

          <Card className="practice-profile-form-card">
            <div className="practice-profile-form-header">
              <div>
                <span>Professional registrations</span>
                <h3>{selectedTherapist ? 'Registration details' : 'Save therapist first'}</h3>
              </div>
              {canEditTherapists && selectedTherapistId && (
                <Button variant="secondary" onClick={startCreateRegistration}>
                  Add Registration
                </Button>
              )}
            </div>

            {selectedTherapistId ? (
              <>
                <div className="practice-registration-list">
                  {selectedTherapistRegistrations.length === 0 ? (
                    <span>No registrations captured yet.</span>
                  ) : (
                    selectedTherapistRegistrations.map((registration) => (
                      <button
                        className={selectedRegistrationId === registration.id ? 'active' : ''}
                        type="button"
                        onClick={() => viewRegistration(registration)}
                        key={registration.id}
                      >
                        <strong>{registration.registration_body} · {registration.registration_number}</strong>
                        <span>{registration.registration_type || 'No type'} · {registration.country}</span>
                        <div>
                          {registration.is_primary && <StatusBadge tone="info">Primary</StatusBadge>}
                          <StatusBadge tone={registration.is_active ? 'success' : 'neutral'}>
                            {registration.is_active ? 'Active' : 'Inactive'}
                          </StatusBadge>
                        </div>
                      </button>
                    ))
                  )}
                </div>

                {(isCreatingRegistration || selectedRegistration) && <div className="practice-registration-editor-header">
                  <span>{selectedRegistration ? (isRegistrationEditing ? 'Edit registration' : 'Saved registration') : 'New registration'}</span>
                  {canEditTherapists && selectedRegistration && (
                    <EditSaveControls
                      isEditing={isRegistrationEditing}
                      isSaving={savingRegistration}
                      onEdit={() => setIsRegistrationEditing(true)}
                      onSave={saveRegistration}
                      editLabel="Edit professional registration"
                      saveLabel="Save professional registration"
                    />
                  )}
                </div>}

                {(isCreatingRegistration || selectedRegistration) && <div className="settings-form-grid practice-registration-form">
                  <EditableField label="Registration body" isEditing={showRegistrationFields} value={registrationForm.registration_body}>
                    <select value={registrationForm.registration_body} disabled={isRegistrationReadOnly} onChange={(event) => updateRegistrationField('registration_body', event.target.value)}>
                      {registrationBodyOptions.map((body) => <option value={body} key={body}>{body}</option>)}
                    </select>
                  </EditableField>
                  <EditableField label="Registration number" isEditing={showRegistrationFields} value={registrationForm.registration_number}>
                    <input value={registrationForm.registration_number} disabled={isRegistrationReadOnly} onChange={(event) => updateRegistrationField('registration_number', event.target.value)} />
                  </EditableField>
                  <EditableField label="Registration type" isEditing={showRegistrationFields} value={registrationForm.registration_type}>
                    <input value={registrationForm.registration_type} disabled={isRegistrationReadOnly} onChange={(event) => updateRegistrationField('registration_type', event.target.value)} />
                  </EditableField>
                  <EditableField label="Country" isEditing={showRegistrationFields} value={registrationForm.country}>
                    <select value={registrationForm.country} disabled={isRegistrationReadOnly} onChange={(event) => updateRegistrationField('country', event.target.value)}>
                      {countryOptions.map((country) => <option value={country} key={country}>{country}</option>)}
                    </select>
                  </EditableField>
                  <EditableField label="Valid from" isEditing={showRegistrationFields} value={registrationForm.valid_from}>
                    <input type="date" value={registrationForm.valid_from} disabled={isRegistrationReadOnly} onChange={(event) => updateRegistrationField('valid_from', event.target.value)} />
                  </EditableField>
                  <EditableField label="Valid until" isEditing={showRegistrationFields} value={registrationForm.valid_until}>
                    <input type="date" value={registrationForm.valid_until} disabled={isRegistrationReadOnly} onChange={(event) => updateRegistrationField('valid_until', event.target.value)} />
                  </EditableField>
                  <EditableField label="Status" isEditing={showRegistrationFields} value={registrationForm.is_active ? 'Active' : 'Inactive'}>
                    <select value={registrationForm.is_active ? 'active' : 'inactive'} disabled={isRegistrationReadOnly} onChange={(event) => updateRegistrationField('is_active', event.target.value === 'active')}>
                      <option value="active">Active</option>
                      <option value="inactive">Inactive</option>
                    </select>
                  </EditableField>
                  <EditableField label="Primary registration" isEditing={showRegistrationFields} value={registrationForm.is_primary ? 'Yes' : 'No'}>
                    <div className="practice-number-toggle">
                      <input type="checkbox" checked={registrationForm.is_primary} disabled={isRegistrationReadOnly} onChange={(event) => updateRegistrationField('is_primary', event.target.checked)} />
                      <span>Primary registration</span>
                    </div>
                  </EditableField>
                </div>}

                {canEditTherapists && isCreatingRegistration && !selectedRegistration && (
                  <div className="practice-registration-actions">
                    <Button disabled={savingRegistration || !selectedTherapistId} onClick={saveRegistration}>
                      {savingRegistration ? 'Saving' : selectedRegistration ? 'Save Registration' : 'Add Registration'}
                    </Button>
                  </div>
                )}
              </>
            ) : (
              <EmptyState title="Select or create a therapist" description="Professional registrations are linked to a saved therapist profile." />
            )}
          </Card>

        </div>}
      </div>
    </div>
  )
}

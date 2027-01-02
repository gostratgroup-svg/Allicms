import { SOUTH_AFRICAN_PROVINCES } from './patientLinkOnboardingFlow.ts'
import { getPasswordConfirmationError, getPasswordPolicyError, isValidEmail } from './passwordPolicy.ts'
import { normalizeWebsite } from './website.ts'

export const PRACTICE_ONBOARDING_PROVINCES = SOUTH_AFRICAN_PROVINCES

export const emptyPracticeOnboardingDetails = {
  legal_name: '',
  trading_name: '',
  business_registration_number: '',
  tax_number: '',
  main_email: '',
  main_phone: '',
  website: '',
  address_line_1: '',
  address_line_2: '',
  suburb: '',
  city: '',
  province: '',
  postal_code: '',
}

export type PracticeOnboardingDetails = typeof emptyPracticeOnboardingDetails

export type PracticeOnboardingField = keyof PracticeOnboardingDetails | 'password' | 'confirmation'

export type PracticeOnboardingFieldErrors = Partial<Record<PracticeOnboardingField, string>>

export const PRACTICE_ONBOARDING_FIELD_ORDER: PracticeOnboardingField[] = [
  'legal_name',
  'trading_name',
  'business_registration_number',
  'tax_number',
  'main_email',
  'main_phone',
  'website',
  'address_line_1',
  'address_line_2',
  'suburb',
  'city',
  'province',
  'postal_code',
  'password',
  'confirmation',
]

const requiredDetailFields: Array<keyof PracticeOnboardingDetails> = [
  'legal_name',
  'trading_name',
  'main_email',
  'main_phone',
  'address_line_1',
  'suburb',
  'city',
  'province',
  'postal_code',
]

const PROVINCE_ALIASES: Record<string, (typeof SOUTH_AFRICAN_PROVINCES)[number]> = {
  gp: 'Gauteng',
  gau: 'Gauteng',
  'kwazulu natal': 'KwaZulu-Natal',
  kzn: 'KwaZulu-Natal',
  'kwazulu-natal': 'KwaZulu-Natal',
  nw: 'North West',
  'north-west': 'North West',
  ec: 'Eastern Cape',
  fs: 'Free State',
  lp: 'Limpopo',
  mp: 'Mpumalanga',
  nc: 'Northern Cape',
  wc: 'Western Cape',
}

export function canonicalProvince(value: string) {
  const trimmed = value.trim().replace(/\s+/g, ' ')
  if (!trimmed) return ''
  const exact = SOUTH_AFRICAN_PROVINCES.find((province) => province.toLowerCase() === trimmed.toLowerCase())
  if (exact) return exact
  return PROVINCE_ALIASES[trimmed.toLowerCase()] ?? trimmed
}

export function isSouthAfricanPostalCode(value: string) {
  return /^\d{4}$/.test(value.trim())
}

export function readPracticeOnboardingForm(
  form: HTMLFormElement,
  fallback: PracticeOnboardingDetails,
): PracticeOnboardingDetails {
  const data = new FormData(form)
  const read = (field: keyof PracticeOnboardingDetails) => {
    const value = data.get(field)
    return typeof value === 'string' ? value : fallback[field]
  }

  return {
    legal_name: read('legal_name'),
    trading_name: read('trading_name'),
    business_registration_number: read('business_registration_number'),
    tax_number: read('tax_number'),
    main_email: read('main_email'),
    main_phone: read('main_phone'),
    website: read('website'),
    address_line_1: read('address_line_1'),
    address_line_2: read('address_line_2'),
    suburb: read('suburb'),
    city: read('city'),
    province: canonicalProvince(read('province')),
    postal_code: read('postal_code'),
  }
}

export function validatePracticeOnboardingForm(
  details: PracticeOnboardingDetails,
  password: string,
  confirmation: string,
): PracticeOnboardingFieldErrors {
  const nextErrors: PracticeOnboardingFieldErrors = {}
  const province = canonicalProvince(details.province)

  for (const field of requiredDetailFields) {
    const value = field === 'province' ? province : details[field].trim()
    if (!value) {
      nextErrors[field] = field === 'province' ? 'Please choose a province.' : 'This field is required.'
    }
  }

  if (province && !SOUTH_AFRICAN_PROVINCES.includes(province as (typeof SOUTH_AFRICAN_PROVINCES)[number])) {
    nextErrors.province = 'Please choose a province.'
  }

  if (details.main_email.trim() && !isValidEmail(details.main_email.trim())) {
    nextErrors.main_email = 'Please enter a valid practice email.'
  }

  const website = normalizeWebsite(details.website)
  if (website && !/^https?:\/\//i.test(website)) {
    nextErrors.website = 'Please enter a website such as https://www.example.co.za.'
  }

  if (details.postal_code.trim() && !isSouthAfricanPostalCode(details.postal_code)) {
    nextErrors.postal_code = 'Please enter a 4-digit South African postal code.'
  }

  const passwordError = getPasswordPolicyError(password)
  if (passwordError) nextErrors.password = passwordError

  const confirmationError = getPasswordConfirmationError(password, confirmation)
  if (confirmationError) nextErrors.confirmation = confirmationError

  return nextErrors
}

export function firstPracticeOnboardingErrorField(errors: PracticeOnboardingFieldErrors) {
  return PRACTICE_ONBOARDING_FIELD_ORDER.find((field) => errors[field]) ?? null
}

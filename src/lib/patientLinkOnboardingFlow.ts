import { isSignaturePngDataUrl } from './patientLinkSignature.ts'

export const SOUTH_AFRICAN_PROVINCES = [
  'Eastern Cape',
  'Free State',
  'Gauteng',
  'KwaZulu-Natal',
  'Limpopo',
  'Mpumalanga',
  'Northern Cape',
  'North West',
  'Western Cape',
] as const

export type PatientLinkOnboardingForm = {
  form_id: string
  name: string
  description?: string | null
  questions: Array<{
    question_key: string
    question_type: 'number' | 'date' | 'short_text' | 'long_text' | 'single_choice' | 'multiple_choice' | 'yes_no' | 'profile_field'
    question_text: string
    help_text: string
    is_required: boolean
    options: string[]
    profile_value?: string | null
  }>
}

export type PatientLinkOnboardingAnswers = {
  preferred_name: string
  date_of_birth: string
  email: string
  phone: string
  address_line_1: string
  address_line_2: string
  suburb: string
  city: string
  province: string
  postal_code: string
  has_medical_aid: boolean | null
  medical_aid_name: string
  medical_aid_number: string
  medical_aid_plan: string
  medical_aid_dependant_code: string
  main_member_name: string
  responsible_choice: 'myself' | 'someone_else' | ''
  guardian_full_name: string
  guardian_relationship: string
  guardian_email: string
  guardian_phone: string
  popia_accepted: boolean
  signed_by_name: string
  signature_png: string
  formAnswers: Record<string, Record<string, string | string[]>>
}

export type PatientLinkOnboardingStepId =
  | 'welcome'
  | 'about'
  | 'contact'
  | 'address'
  | 'medical'
  | 'guardian'
  | 'consent'
  | 'review'
  | `form:${string}`

export function emptyOnboardingAnswers(): PatientLinkOnboardingAnswers {
  return {
    preferred_name: '',
    date_of_birth: '',
    email: '',
    phone: '',
    address_line_1: '',
    address_line_2: '',
    suburb: '',
    city: '',
    province: '',
    postal_code: '',
    has_medical_aid: null,
    medical_aid_name: '',
    medical_aid_number: '',
    medical_aid_plan: '',
    medical_aid_dependant_code: '',
    main_member_name: '',
    responsible_choice: '',
    guardian_full_name: '',
    guardian_relationship: '',
    guardian_email: '',
    guardian_phone: '',
    popia_accepted: false,
    signed_by_name: '',
    signature_png: '',
    formAnswers: {},
  }
}

export function onboardingWelcomeCopy(confirmDetails = false) {
  if (confirmDetails) {
    return {
      titleSuffix: 'please confirm your details',
      body: 'The practice already added your information. Check it, correct anything that is wrong, then sign the consent. It takes about 3 minutes.',
      startLabel: 'Confirm details',
    }
  }
  return {
    titleSuffix: '',
    body: "Let's get all your details ready before we get going. It takes about 3 minutes.",
    startLabel: 'Start',
  }
}

export function onboardingStepTitle(
  step: PatientLinkOnboardingStepId,
  forms: PatientLinkOnboardingForm[],
  confirmDetails = false,
) {
  if (step === 'about') return confirmDetails ? 'Please confirm what we should call you' : 'What should we call you?'
  if (step === 'contact') return confirmDetails ? 'Please confirm how the practice can reach you' : 'How can the practice reach you?'
  if (step === 'address') return confirmDetails ? 'Please confirm where you live' : 'Where do you live?'
  if (step === 'medical') return confirmDetails ? 'Please confirm your medical aid details' : 'Do you have medical aid?'
  if (step === 'guardian') return confirmDetails ? 'Please confirm who is responsible for accounts' : 'Who is responsible for accounts?'
  if (step === 'consent') return 'A quick consent before we finish'
  if (step === 'review') return confirmDetails ? 'Please confirm this all looks right' : 'Does this all look right?'
  if (step.startsWith('form:')) return forms.find((form) => `form:${form.form_id}` === step)?.name ?? 'A few more questions'
  return 'Welcome'
}

export function onboardingStepHelp(
  step: PatientLinkOnboardingStepId,
  forms: PatientLinkOnboardingForm[],
  confirmDetails = false,
) {
  if (step === 'about') {
    return confirmDetails
      ? 'These details were added by the practice. Change anything that is wrong.'
      : 'We’ll use this name on your file. Your date of birth helps the practice prepare.'
  }
  if (step === 'contact') return 'These details are already filled in if the practice has them. Change anything that is out of date.'
  if (step === 'address') {
    return confirmDetails
      ? 'Check the address the practice has on file. This stays with the practice for care and billing.'
      : 'This stays with the practice for care and billing.'
  }
  if (step === 'medical') return 'If you have medical aid, we’ll ask for the scheme details next.'
  if (step === 'guardian') return 'Choose yourself if you look after your own account.'
  if (step === 'consent') return 'Tick the consent box, type your full name, then sign in the box.'
  if (step === 'review') {
    return confirmDetails
      ? 'You can edit any section before you sign and submit.'
      : 'You can edit any section before you submit.'
  }
  if (step.startsWith('form:')) return forms.find((form) => `form:${form.form_id}` === step)?.description || 'Please complete these questions so the practice can prepare.'
  return ''
}

export function onboardingSteps(options: {
  detailsSubmitted?: boolean
  forms?: PatientLinkOnboardingForm[]
}): PatientLinkOnboardingStepId[] {
  const steps: PatientLinkOnboardingStepId[] = ['welcome']
  if (!options.detailsSubmitted) {
    steps.push('about', 'contact', 'address', 'medical', 'guardian')
  }
  for (const form of options.forms ?? []) {
    steps.push(`form:${form.form_id}`)
  }
  if (!options.detailsSubmitted) {
    steps.push('consent', 'review')
  } else if ((options.forms ?? []).length > 0) {
    steps.push('review')
  }
  return steps
}

function isEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())
}

export function validateOnboardingStep(
  step: PatientLinkOnboardingStepId,
  answers: PatientLinkOnboardingAnswers,
  forms: PatientLinkOnboardingForm[] = [],
): string {
  if (step === 'about') {
    if (!answers.preferred_name.trim()) return 'Please tell us the name you like to use.'
    if (!answers.date_of_birth) return 'Please add your date of birth.'
  }
  if (step === 'contact') {
    if (!answers.email.trim() && !answers.phone.trim()) return 'Please add an email address or cellphone number.'
    if (answers.email.trim() && !isEmail(answers.email)) return 'Please enter a valid email address.'
  }
  if (step === 'address') {
    if (!answers.address_line_1.trim()) return 'Please add your street address.'
    if (!answers.city.trim()) return 'Please add your city.'
    if (!answers.province.trim()) return 'Please choose your province.'
  }
  if (step === 'medical') {
    if (answers.has_medical_aid === null) return 'Please tell us whether you have medical aid.'
    if (answers.has_medical_aid) {
      if (!answers.medical_aid_name.trim()) return 'Please add the medical aid scheme.'
      if (!answers.medical_aid_number.trim()) return 'Please add the member number.'
    }
  }
  if (step === 'guardian') {
    if (!answers.responsible_choice) return 'Please tell us who is responsible for accounts.'
    if (answers.responsible_choice === 'someone_else') {
      if (!answers.guardian_full_name.trim()) return 'Please add the responsible person’s name.'
      if (!answers.guardian_relationship.trim()) return 'Please add their relationship to you.'
    }
  }
  if (step.startsWith('form:')) {
    const form = forms.find((item) => `form:${item.form_id}` === step)
    const current = answers.formAnswers[form?.form_id ?? ''] ?? {}
    for (const question of form?.questions ?? []) {
      if (!question.is_required || question.question_type === 'profile_field') continue
      const value = current[question.question_key]
      const empty = Array.isArray(value) ? value.length === 0 : !String(value ?? '').trim()
      if (empty) return `Please answer: ${question.question_text}`
    }
  }
  if (step === 'consent') {
    if (!answers.popia_accepted) return 'Please tick the consent box to continue.'
    if (!answers.signed_by_name.trim()) return 'Please type your full name.'
    if (!isSignaturePngDataUrl(answers.signature_png)) return 'Please sign in the signature box.'
  }
  return ''
}

export function intakeSubmitPayload(answers: PatientLinkOnboardingAnswers, patientName: string) {
  const myself = answers.responsible_choice === 'myself'
  return {
    preferred_name: answers.preferred_name,
    date_of_birth: answers.date_of_birth,
    email: answers.email,
    phone: answers.phone,
    address_line_1: answers.address_line_1,
    address_line_2: answers.address_line_2,
    suburb: answers.suburb,
    city: answers.city,
    province: answers.province,
    postal_code: answers.postal_code,
    has_medical_aid: Boolean(answers.has_medical_aid),
    medical_aid_name: answers.has_medical_aid ? answers.medical_aid_name : '',
    medical_aid_number: answers.has_medical_aid ? answers.medical_aid_number : '',
    medical_aid_plan: answers.has_medical_aid ? answers.medical_aid_plan : '',
    medical_aid_dependant_code: answers.has_medical_aid ? answers.medical_aid_dependant_code : '',
    main_member_name: answers.has_medical_aid ? answers.main_member_name : '',
    guardian_full_name: myself ? patientName : answers.guardian_full_name,
    guardian_relationship: myself ? 'self' : answers.guardian_relationship,
    guardian_email: myself ? answers.email : answers.guardian_email,
    guardian_phone: myself ? answers.phone : answers.guardian_phone,
    popia_accepted: answers.popia_accepted,
    signed_by_name: answers.signed_by_name,
    signature_png: answers.signature_png,
  }
}

export function formSubmitAnswers(form: PatientLinkOnboardingForm, answers: PatientLinkOnboardingAnswers) {
  const current = answers.formAnswers[form.form_id] ?? {}
  return form.questions.map((question) => {
    const value = current[question.question_key]
    return {
      question_key: question.question_key,
      answer_text: Array.isArray(value) ? value.join(', ') : value ?? '',
      answer_json: Array.isArray(value) ? value : null,
    }
  })
}

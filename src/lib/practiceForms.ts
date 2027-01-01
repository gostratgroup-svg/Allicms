export const PRACTICE_FORM_PURPOSES = ['onboarding', 'intake', 'assessment', 'other'] as const
export type PracticeFormPurpose = (typeof PRACTICE_FORM_PURPOSES)[number]

export const PRACTICE_FORM_QUESTION_TYPES = [
  'short_text',
  'long_text',
  'single_choice',
  'multiple_choice',
  'yes_no',
  'date',
  'number',
  'profile_field',
] as const
export type PracticeFormQuestionType = (typeof PRACTICE_FORM_QUESTION_TYPES)[number]

export type PracticeFormQuestionDraft = {
  question_key: string
  question_type: PracticeFormQuestionType
  question_text: string
  help_text: string
  is_required: boolean
  is_active: boolean
  display_order: number
  options: string[]
  profile_field_key: string
}

export type PracticeFormSummary = {
  id: string
  name: string
  description: string | null
  purpose: PracticeFormPurpose
  is_active: boolean
  include_in_patient_link_onboarding: boolean
  current_version_number: number
}

export type BookingFormStatus = {
  form_id: string
  name: string
  purpose: string
  status: 'not_started' | 'in_progress' | 'completed'
  submission_id: string | null
}

export type PatientFormSubmission = {
  id: string
  form_id: string
  form_name: string
  purpose: string
  form_version_number: number
  booking_id: string | null
  status: string
  captured_by: 'patient' | 'staff'
  captured_by_name: string | null
  completed_at: string | null
  updated_at: string
  answers: Array<{
    question_key: string
    question_type: string
    question_text: string
    help_text: string | null
    profile_field_key: string | null
    answer_text: string | null
    answer_json: unknown
  }>
}

export const STANDARD_ONBOARDING_FIELDS = [
  { key: 'first_name', label: 'First name', keywords: ['first name', 'firstname', 'given name', 'forename'] },
  { key: 'last_name', label: 'Last name', keywords: ['last name', 'lastname', 'surname', 'family name'] },
  { key: 'preferred_name', label: 'Preferred name', keywords: ['preferred name', 'known as', 'nickname'] },
  { key: 'title', label: 'Title', keywords: ['title', 'salutation'] },
  { key: 'date_of_birth', label: 'Date of birth', keywords: ['date of birth', 'dob', 'birth date', 'birthday'] },
  { key: 'id_number', label: 'ID number', keywords: ['id number', 'identity number', 'id no', 'passport'] },
  { key: 'email', label: 'Email', keywords: ['email', 'e-mail', 'email address'] },
  { key: 'phone', label: 'Cell number', keywords: ['phone', 'cellphone', 'cell number', 'mobile', 'telephone'] },
  { key: 'gender', label: 'Gender', keywords: ['gender', 'sex'] },
  { key: 'language', label: 'Language', keywords: ['language', 'home language'] },
  { key: 'address_line_1', label: 'Address', keywords: ['address', 'street', 'address line'] },
  { key: 'suburb', label: 'Suburb', keywords: ['suburb'] },
  { key: 'city', label: 'City', keywords: ['city', 'town'] },
  { key: 'province', label: 'Province', keywords: ['province', 'state'] },
  { key: 'postal_code', label: 'Postal code', keywords: ['postal code', 'postcode', 'zip'] },
  { key: 'has_medical_aid', label: 'Has medical aid', keywords: ['medical aid', 'medical scheme'] },
  { key: 'medical_aid_name', label: 'Medical aid name', keywords: ['medical aid name', 'scheme name', 'medical scheme name'] },
  { key: 'medical_aid_number', label: 'Medical aid number', keywords: ['medical aid number', 'member number', 'scheme number'] },
  { key: 'medical_aid_plan', label: 'Medical aid plan', keywords: ['medical aid plan', 'scheme plan', 'option'] },
  { key: 'medical_aid_dependant_code', label: 'Dependant code', keywords: ['dependant', 'dependent code'] },
  { key: 'main_member_name', label: 'Main member name', keywords: ['main member', 'principal member'] },
  { key: 'guardian_full_name', label: 'Guardian name', keywords: ['guardian', 'parent name', 'responsible party', 'next of kin'] },
  { key: 'guardian_relationship', label: 'Guardian relationship', keywords: ['relationship', 'guardian relationship'] },
  { key: 'guardian_email', label: 'Guardian email', keywords: ['guardian email', 'parent email'] },
  { key: 'guardian_phone', label: 'Guardian phone', keywords: ['guardian phone', 'parent phone', 'guardian cell'] },
] as const

export type StandardOnboardingFieldKey = (typeof STANDARD_ONBOARDING_FIELDS)[number]['key']

function normalizeLabel(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

export function matchStandardOnboardingField(questionLabel: string) {
  const needle = normalizeLabel(questionLabel)
  if (!needle) return null

  let best: { key: StandardOnboardingFieldKey; label: string; score: number } | null = null
  for (const field of STANDARD_ONBOARDING_FIELDS) {
    const candidates = [normalizeLabel(field.label), ...field.keywords.map(normalizeLabel)]
    for (const candidate of candidates) {
      if (!candidate) continue
      const exact = needle === candidate
      const contains = needle.includes(candidate) || candidate.includes(needle)
      const score = exact ? 3 : contains && Math.min(needle.length, candidate.length) >= 4 ? 2 : 0
      if (score > 0 && (!best || score > best.score)) {
        best = { key: field.key, label: field.label, score }
      }
    }
  }
  return best
}

export function emptyPracticeFormQuestion(order: number): PracticeFormQuestionDraft {
  return {
    question_key: `q${order}`,
    question_type: 'short_text',
    question_text: '',
    help_text: '',
    is_required: false,
    is_active: true,
    display_order: order,
    options: [],
    profile_field_key: '',
  }
}

export function moveQuestion(questions: PracticeFormQuestionDraft[], index: number, direction: -1 | 1) {
  const nextIndex = index + direction
  if (nextIndex < 0 || nextIndex >= questions.length) return questions
  const next = [...questions]
  const [item] = next.splice(index, 1)
  next.splice(nextIndex, 0, item)
  return next.map((question, order) => ({ ...question, display_order: order + 1 }))
}

export function formatFormAnswer(answer: { answer_text: string | null; answer_json: unknown }) {
  if (Array.isArray(answer.answer_json)) return answer.answer_json.map(String).join(', ')
  if (answer.answer_text) return answer.answer_text
  if (answer.answer_json == null) return 'Not answered'
  return String(answer.answer_json)
}

export function formStatusLabel(status: string) {
  if (status === 'completed') return 'Completed'
  if (status === 'in_progress') return 'In progress'
  return 'Not started'
}

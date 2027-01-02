import { parseCsv } from './priceListImport.ts'
import { SOUTH_AFRICAN_PROVINCES } from './patientLinkOnboardingFlow.ts'

export { parseCsv }

export const PATIENT_IMPORT_FIELDS = [
  'first_name',
  'last_name',
  'preferred_name',
  'title',
  'date_of_birth',
  'id_number',
  'gender',
  'language',
  'email',
  'phone',
  'patient_type',
  'referral_source',
  'address_line_1',
  'address_line_2',
  'suburb',
  'city',
  'province',
  'postal_code',
  'country',
  'has_medical_aid',
  'medical_aid_name',
  'medical_aid_number',
  'medical_aid_plan',
  'medical_aid_dependant_code',
  'main_member_name',
  'main_member_id_number',
  'referring_professional',
  'referring_practice',
  'medical_conditions',
  'current_medication',
  'medical_notes',
  'responsible_full_name',
  'responsible_relationship',
  'responsible_id_number',
  'responsible_email',
  'responsible_phone',
  'responsible_medical_aid_member_number',
  'responsible_medical_aid_dependant_code',
  'emergency_full_name',
  'emergency_phone',
  'emergency_relationship',
  'emergency_email',
  'emergency_notes',
] as const

export type PatientImportField = (typeof PATIENT_IMPORT_FIELDS)[number]

export const PATIENT_IMPORT_FIELD_LABELS: Record<PatientImportField, string> = {
  first_name: 'First name',
  last_name: 'Surname',
  preferred_name: 'Preferred name',
  title: 'Title',
  date_of_birth: 'Date of birth',
  id_number: 'ID number',
  gender: 'Gender',
  language: 'Language',
  email: 'Email',
  phone: 'Phone',
  patient_type: 'Patient type',
  referral_source: 'Referral source',
  address_line_1: 'Address line 1',
  address_line_2: 'Address line 2',
  suburb: 'Suburb',
  city: 'City',
  province: 'Province',
  postal_code: 'Postal code',
  country: 'Country',
  has_medical_aid: 'Has medical aid',
  medical_aid_name: 'Medical aid scheme',
  medical_aid_number: 'Medical aid number',
  medical_aid_plan: 'Medical aid plan',
  medical_aid_dependant_code: 'Dependant code',
  main_member_name: 'Main member name',
  main_member_id_number: 'Main member ID number',
  referring_professional: 'Referring professional',
  referring_practice: 'Referring practice',
  medical_conditions: 'Medical conditions',
  current_medication: 'Current medication',
  medical_notes: 'Medical notes',
  responsible_full_name: 'Responsible person name',
  responsible_relationship: 'Responsible person relationship',
  responsible_id_number: 'Responsible person ID number',
  responsible_email: 'Responsible person email',
  responsible_phone: 'Responsible person phone',
  responsible_medical_aid_member_number: 'Responsible person medical aid number',
  responsible_medical_aid_dependant_code: 'Responsible person dependant code',
  emergency_full_name: 'Emergency contact name',
  emergency_phone: 'Emergency contact phone',
  emergency_relationship: 'Emergency contact relationship',
  emergency_email: 'Emergency contact email',
  emergency_notes: 'Emergency contact notes',
}

const HEADER_ALIASES: Record<PatientImportField, string[]> = {
  first_name: ['first_name', 'firstname', 'first', 'given_name', 'givenname', 'name', 'patient_name', 'patient_first_name'],
  last_name: ['last_name', 'lastname', 'surname', 'family_name', 'familyname', 'last', 'patient_surname', 'patient_last_name'],
  preferred_name: ['preferred_name', 'preferred', 'nickname', 'known_as', 'goes_by'],
  title: ['title', 'salutation'],
  date_of_birth: ['date_of_birth', 'dob', 'birth_date', 'birthdate', 'birthday', 'dateofbirth'],
  id_number: ['id_number', 'id', 'identity_number', 'sa_id', 'id_no', 'identity', 'rsa_id', 'south_african_id'],
  gender: ['gender', 'sex'],
  language: ['language', 'home_language', 'preferred_language'],
  email: ['email', 'email_address', 'e_mail', 'patient_email'],
  phone: ['phone', 'cellphone', 'cell', 'mobile', 'phone_number', 'cell_number', 'mobile_number', 'contact_number', 'telephone'],
  patient_type: ['patient_type', 'type', 'age_group'],
  referral_source: ['referral_source', 'referral', 'referred_by', 'source'],
  address_line_1: ['address_line_1', 'address1', 'address', 'street', 'street_address', 'address_1'],
  address_line_2: ['address_line_2', 'address2', 'address_2'],
  suburb: ['suburb', 'area'],
  city: ['city', 'town'],
  province: ['province', 'state', 'region'],
  postal_code: ['postal_code', 'postcode', 'zip', 'zip_code', 'postal'],
  country: ['country'],
  has_medical_aid: ['has_medical_aid', 'medical_aid', 'has_aid', 'medicalaid'],
  medical_aid_name: ['medical_aid_name', 'scheme', 'medical_scheme', 'aid_scheme', 'medical_aid_scheme'],
  medical_aid_number: ['medical_aid_number', 'member_number', 'aid_number', 'medical_aid_no', 'membership_number'],
  medical_aid_plan: ['medical_aid_plan', 'plan', 'option', 'medical_aid_option'],
  medical_aid_dependant_code: ['medical_aid_dependant_code', 'dependant_code', 'dependent_code', 'dep_code'],
  main_member_name: ['main_member_name', 'main_member', 'principal_member'],
  main_member_id_number: ['main_member_id_number', 'main_member_id', 'principal_member_id'],
  referring_professional: ['referring_professional', 'referring_doctor', 'referrer'],
  referring_practice: ['referring_practice'],
  medical_conditions: ['medical_conditions', 'conditions', 'diagnoses'],
  current_medication: ['current_medication', 'medication', 'medications'],
  medical_notes: ['medical_notes', 'medical_note'],
  responsible_full_name: ['responsible_full_name', 'responsible_person', 'guardian', 'guardian_name', 'parent', 'parent_name', 'account_holder'],
  responsible_relationship: ['responsible_relationship', 'guardian_relationship', 'relationship', 'parent_relationship'],
  responsible_id_number: ['responsible_id_number', 'guardian_id_number', 'guardian_id'],
  responsible_email: ['responsible_email', 'guardian_email', 'parent_email'],
  responsible_phone: ['responsible_phone', 'guardian_phone', 'parent_phone', 'guardian_cellphone'],
  responsible_medical_aid_member_number: ['responsible_medical_aid_member_number', 'guardian_medical_aid_number'],
  responsible_medical_aid_dependant_code: ['responsible_medical_aid_dependant_code', 'guardian_dependant_code'],
  emergency_full_name: ['emergency_full_name', 'emergency_contact', 'emergency_name', 'emergency_contact_name'],
  emergency_phone: ['emergency_phone', 'emergency_contact_phone', 'emergency_number'],
  emergency_relationship: ['emergency_relationship', 'emergency_contact_relationship'],
  emergency_email: ['emergency_email', 'emergency_contact_email'],
  emergency_notes: ['emergency_notes', 'emergency_contact_notes'],
}

export const PATIENT_IMPORT_TEMPLATE_HEADERS = PATIENT_IMPORT_FIELDS.join(',')

export const PATIENT_IMPORT_TEMPLATE = [
  PATIENT_IMPORT_TEMPLATE_HEADERS,
  'Amina,Cole,Ami,,2016-04-12,,Female,English,ami.cole@example.test,021 000 0101,child,School,18 Kloof Street,,Gardens,Cape Town,Western Cape,8001,South Africa,yes,Example Medical Aid,123456,Classic,01,Jordan Cole,8001015009087,Dr Naidoo,Gardens Rooms,Asthma,None noted,,Jordan Cole,parent,,jordan.cole@example.test,021 000 0102,123456,01,Sam Cole,021 000 0103,guardian,sam.cole@example.test,',
  'Thabo,Mokoena,Thabo,Mr,1988-11-03,8811035800084,Male,English,thabo.mokoena@example.test,082 000 0104,adult,,12 Orange Street,,Gardens,Cape Town,Western Cape,8001,South Africa,no,,,,,,,,,,Thabo Mokoena,self,,thabo.mokoena@example.test,082 000 0104,,,Lerato Mokoena,082 000 0105,spouse,,',
].join('\n')

export type ExistingPatientMatch = {
  id: string
  first_name: string
  last_name: string
  date_of_birth?: string | null
  id_number?: string | null
  email?: string | null
  patient_number?: string | null
}

export type PatientImportValues = Record<PatientImportField, string>

export type PatientImportRow = PatientImportValues & {
  rowNumber: number
  skip: boolean
  manualSkip: boolean
  problems: string[]
  duplicateReasons: string[]
}

export type PatientImportResultItem = {
  rowNumber: number
  patientId?: string
  patientNumber?: string
  name: string
  reason?: string
}

export type PatientImportResult = {
  created: PatientImportResultItem[]
  skipped: PatientImportResultItem[]
  failed: PatientImportResultItem[]
}

const PATIENT_TYPES = new Set(['adult', 'teen', 'child', 'other', 'unspecified'])

function normaliseHeader(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')
}

export function autoMatchPatientHeaders(headers: string[]): Partial<Record<PatientImportField, number>> {
  const mapping: Partial<Record<PatientImportField, number>> = {}
  const used = new Set<number>()
  for (const field of PATIENT_IMPORT_FIELDS) {
    const index = headers.findIndex((header, headerIndex) => {
      if (used.has(headerIndex)) return false
      return HEADER_ALIASES[field].includes(normaliseHeader(header))
    })
    if (index >= 0) {
      mapping[field] = index
      used.add(index)
    }
  }
  return mapping
}

export function emptyPatientImportValues(): PatientImportValues {
  return Object.fromEntries(PATIENT_IMPORT_FIELDS.map((field) => [field, ''])) as PatientImportValues
}

export function spreadsheetCellText(value: unknown): string {
  if (value == null) return ''
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const year = value.getFullYear()
    const month = String(value.getMonth() + 1).padStart(2, '0')
    const day = String(value.getDate()).padStart(2, '0')
    return `${year}-${month}-${day}`
  }
  return String(value).trim()
}

export function parseImportDate(value: string): string | null {
  const trimmed = value.trim()
  if (!trimmed) return null
  const iso = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (iso) return validDateParts(iso[1], iso[2], iso[3])
  const dmy = trimmed.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/)
  if (dmy) return validDateParts(dmy[3], dmy[2].padStart(2, '0'), dmy[1].padStart(2, '0'))
  return null
}

function validDateParts(year: string, month: string, day: string) {
  const y = Number(year)
  const m = Number(month)
  const d = Number(day)
  const date = new Date(Date.UTC(y, m - 1, d))
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null
  if (y < 1900 || date.getTime() > Date.now()) return null
  return `${year}-${month}-${day}`
}

export function normaliseIdNumber(value: string) {
  return value.replace(/\s+/g, '')
}

export function isValidEmailAddress(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())
}

export function isValidPhoneNumber(value: string) {
  return /^[0-9+\-()\s]{7,}$/.test(value.trim())
}

function parseYesNo(value: string): boolean | null {
  const normalised = value.trim().toLowerCase()
  if (!normalised) return null
  if (['yes', 'y', 'true', '1', 'has medical aid'].includes(normalised)) return true
  if (['no', 'n', 'false', '0', 'none', 'no medical aid'].includes(normalised)) return false
  return null
}

function normaliseProvince(value: string) {
  const trimmed = value.trim()
  if (!trimmed) return ''
  const match = SOUTH_AFRICAN_PROVINCES.find((province) => province.toLowerCase() === trimmed.toLowerCase())
  return match ?? trimmed
}

function normalisePatientType(value: string) {
  const normalised = value.trim().toLowerCase()
  if (!normalised) return 'unspecified'
  if (normalised === 'kid' || normalised === 'kids' || normalised === 'minor') return 'child'
  if (normalised === 'teenager' || normalised === 'adolescent') return 'teen'
  if (normalised === 'grown up' || normalised === 'grown-up') return 'adult'
  return PATIENT_TYPES.has(normalised) ? normalised : value.trim()
}

function readMapped(cells: string[], mapping: Partial<Record<PatientImportField, number>>, field: PatientImportField) {
  const column = mapping[field]
  return column === undefined ? '' : (cells[column] ?? '').trim()
}

export function valuesFromMappedRow(
  cells: string[],
  mapping: Partial<Record<PatientImportField, number>>,
): PatientImportValues {
  const values = emptyPatientImportValues()
  for (const field of PATIENT_IMPORT_FIELDS) {
    values[field] = readMapped(cells, mapping, field)
  }
  const parsedDob = parseImportDate(values.date_of_birth)
  if (parsedDob) values.date_of_birth = parsedDob
  values.id_number = normaliseIdNumber(values.id_number)
  values.responsible_id_number = normaliseIdNumber(values.responsible_id_number)
  values.main_member_id_number = normaliseIdNumber(values.main_member_id_number)
  values.province = normaliseProvince(values.province)
  values.patient_type = normalisePatientType(values.patient_type)
  if (!values.has_medical_aid && (values.medical_aid_name || values.medical_aid_number)) {
    values.has_medical_aid = 'yes'
  }
  return values
}

export function validatePatientImportValues(values: PatientImportValues): string[] {
  const problems: string[] = []
  if (!values.first_name.trim()) problems.push('First name is required')
  if (!values.last_name.trim()) problems.push('Surname is required')
  if (!values.date_of_birth.trim() && !values.id_number.trim()) {
    problems.push('Add a date of birth or ID number')
  }
  if (values.date_of_birth.trim() && !parseImportDate(values.date_of_birth)) {
    problems.push('Date of birth must be a real date, such as 2016-04-12 or 12/04/2016')
  }
  if (values.id_number.trim() && !/^[A-Za-z0-9]{6,20}$/.test(values.id_number.trim())) {
    problems.push('ID number looks incomplete')
  }
  if (values.email.trim() && !isValidEmailAddress(values.email)) problems.push('Email address is not valid')
  if (values.phone.trim() && !isValidPhoneNumber(values.phone)) problems.push('Phone number is not valid')
  if (values.responsible_email.trim() && !isValidEmailAddress(values.responsible_email)) {
    problems.push('Responsible person email is not valid')
  }
  if (values.responsible_phone.trim() && !isValidPhoneNumber(values.responsible_phone)) {
    problems.push('Responsible person phone is not valid')
  }
  if (values.emergency_email.trim() && !isValidEmailAddress(values.emergency_email)) {
    problems.push('Emergency contact email is not valid')
  }
  if (values.emergency_phone.trim() && !isValidPhoneNumber(values.emergency_phone)) {
    problems.push('Emergency contact phone is not valid')
  }
  if ((values.emergency_full_name.trim() && !values.emergency_phone.trim())
    || (!values.emergency_full_name.trim() && values.emergency_phone.trim())) {
    problems.push('Emergency contact needs both a name and a phone number')
  }
  if (values.has_medical_aid.trim() && parseYesNo(values.has_medical_aid) === null) {
    problems.push('Has medical aid must be yes or no')
  }
  if (parseYesNo(values.has_medical_aid) === true) {
    if (!values.medical_aid_name.trim()) problems.push('Medical aid scheme is required when the patient has medical aid')
    if (!values.medical_aid_number.trim()) problems.push('Medical aid number is required when the patient has medical aid')
  }
  if (values.patient_type.trim() && !PATIENT_TYPES.has(values.patient_type.trim().toLowerCase())) {
    problems.push('Patient type must be adult, teen, child, other or unspecified')
  }
  if (values.province.trim() && !SOUTH_AFRICAN_PROVINCES.some((province) => province === values.province.trim())) {
    problems.push('Province must be a South African province')
  }
  return problems
}

function namesMatch(leftFirst: string, leftLast: string, rightFirst: string, rightLast: string) {
  return leftFirst.trim().toLowerCase() === rightFirst.trim().toLowerCase()
    && leftLast.trim().toLowerCase() === rightLast.trim().toLowerCase()
}

export function duplicateReasonsForRow(
  values: PatientImportValues,
  existing: ExistingPatientMatch[],
  otherRows: Array<{ rowNumber: number; values: PatientImportValues; skip?: boolean }>,
  rowNumber: number,
): string[] {
  const reasons: string[] = []
  const idNumber = normaliseIdNumber(values.id_number).toLowerCase()
  const email = values.email.trim().toLowerCase()
  const dob = parseImportDate(values.date_of_birth) ?? values.date_of_birth.trim()

  for (const patient of existing) {
    const existingId = normaliseIdNumber(patient.id_number ?? '').toLowerCase()
    const existingEmail = (patient.email ?? '').trim().toLowerCase()
    const existingDob = (patient.date_of_birth ?? '').trim()
    const label = [patient.first_name, patient.last_name].filter(Boolean).join(' ')
      + (patient.patient_number ? ` (${patient.patient_number})` : '')
    if (idNumber && existingId && idNumber === existingId) {
      reasons.push(`Same ID number as ${label}`)
    } else if (email && existingEmail && email === existingEmail) {
      reasons.push(`Same email as ${label}`)
    } else if (dob && existingDob && dob === existingDob && namesMatch(values.first_name, values.last_name, patient.first_name, patient.last_name)) {
      reasons.push(`Same name and date of birth as ${label}`)
    }
  }

  for (const other of otherRows) {
    if (other.rowNumber === rowNumber || other.skip) continue
    const otherId = normaliseIdNumber(other.values.id_number).toLowerCase()
    const otherEmail = other.values.email.trim().toLowerCase()
    const otherDob = parseImportDate(other.values.date_of_birth) ?? other.values.date_of_birth.trim()
    if (idNumber && otherId && idNumber === otherId) {
      reasons.push(`Same ID number as row ${other.rowNumber}`)
    } else if (email && otherEmail && email === otherEmail) {
      reasons.push(`Same email as row ${other.rowNumber}`)
    } else if (dob && otherDob && dob === otherDob && namesMatch(values.first_name, values.last_name, other.values.first_name, other.values.last_name)) {
      reasons.push(`Same name and date of birth as row ${other.rowNumber}`)
    }
  }

  return [...new Set(reasons)]
}

export function previewPatientImportRows(
  table: string[][],
  mapping: Partial<Record<PatientImportField, number>>,
  existing: ExistingPatientMatch[] = [],
  previous: PatientImportRow[] = [],
): PatientImportRow[] {
  const previousByRow = new Map(previous.map((row) => [row.rowNumber, row]))
  const drafted = table.slice(1).map((cells, index) => {
    const rowNumber = index + 2
    const prior = previousByRow.get(rowNumber)
    const values = prior ? { ...emptyPatientImportValues(), ...prior } : valuesFromMappedRow(cells, mapping)
    const cleaned = emptyPatientImportValues()
    for (const field of PATIENT_IMPORT_FIELDS) cleaned[field] = values[field] ?? ''
    return {
      rowNumber,
      skip: prior?.manualSkip ?? false,
      manualSkip: prior?.manualSkip ?? false,
      values: cleaned,
    }
  })

  return drafted.map((row) => {
    const problems = validatePatientImportValues(row.values)
    const duplicateReasons = duplicateReasonsForRow(
      row.values,
      existing,
      drafted.map((item) => ({ rowNumber: item.rowNumber, values: item.values, skip: item.manualSkip })),
      row.rowNumber,
    )
    return {
      ...row.values,
      rowNumber: row.rowNumber,
      skip: row.manualSkip || duplicateReasons.length > 0 || problems.length > 0,
      manualSkip: row.manualSkip,
      problems,
      duplicateReasons,
    }
  })
}

export function refreshPatientImportRow(
  row: PatientImportRow,
  existing: ExistingPatientMatch[],
  allRows: PatientImportRow[],
): PatientImportRow {
  const values = emptyPatientImportValues()
  for (const field of PATIENT_IMPORT_FIELDS) values[field] = row[field] ?? ''
  const parsedDob = parseImportDate(values.date_of_birth)
  if (parsedDob) values.date_of_birth = parsedDob
  values.id_number = normaliseIdNumber(values.id_number)
  values.province = normaliseProvince(values.province)
  values.patient_type = normalisePatientType(values.patient_type)
  const problems = validatePatientImportValues(values)
  const duplicateReasons = duplicateReasonsForRow(
    values,
    existing,
    allRows.map((item) => ({
      rowNumber: item.rowNumber,
      values: item.rowNumber === row.rowNumber ? values : item,
      skip: item.rowNumber === row.rowNumber ? row.manualSkip : item.manualSkip,
    })),
    row.rowNumber,
  )
  return {
    ...row,
    ...values,
    skip: row.manualSkip || duplicateReasons.length > 0 || problems.length > 0,
    problems,
    duplicateReasons,
  }
}

export function importablePatientRows(rows: PatientImportRow[]) {
  return rows.filter((row) => !row.skip && row.problems.length === 0 && row.duplicateReasons.length === 0)
}

export function patientImportPayload(rows: PatientImportRow[]) {
  return {
    rows: rows.map((row) => ({
      row_number: row.rowNumber,
      skip: row.skip || row.problems.length > 0 || row.duplicateReasons.length > 0,
      first_name: row.first_name.trim(),
      last_name: row.last_name.trim(),
      preferred_name: row.preferred_name.trim(),
      title: row.title.trim(),
      date_of_birth: parseImportDate(row.date_of_birth) ?? '',
      id_number: normaliseIdNumber(row.id_number),
      gender: row.gender.trim(),
      language: row.language.trim(),
      email: row.email.trim(),
      phone: row.phone.trim(),
      patient_type: normalisePatientType(row.patient_type),
      referral_source: row.referral_source.trim(),
      address_line_1: row.address_line_1.trim(),
      address_line_2: row.address_line_2.trim(),
      suburb: row.suburb.trim(),
      city: row.city.trim(),
      province: row.province.trim(),
      postal_code: row.postal_code.trim(),
      country: row.country.trim() || 'South Africa',
      has_medical_aid: parseYesNo(row.has_medical_aid) === true,
      medical_aid_name: row.medical_aid_name.trim(),
      medical_aid_number: row.medical_aid_number.trim(),
      medical_aid_plan: row.medical_aid_plan.trim(),
      medical_aid_dependant_code: row.medical_aid_dependant_code.trim(),
      main_member_name: row.main_member_name.trim(),
      main_member_id_number: normaliseIdNumber(row.main_member_id_number),
      referring_professional: row.referring_professional.trim(),
      referring_practice: row.referring_practice.trim(),
      medical_conditions: row.medical_conditions.trim(),
      current_medication: row.current_medication.trim(),
      medical_notes: row.medical_notes.trim(),
      responsible_full_name: row.responsible_full_name.trim(),
      responsible_relationship: row.responsible_relationship.trim(),
      responsible_id_number: normaliseIdNumber(row.responsible_id_number),
      responsible_email: row.responsible_email.trim(),
      responsible_phone: row.responsible_phone.trim(),
      responsible_medical_aid_member_number: row.responsible_medical_aid_member_number.trim(),
      responsible_medical_aid_dependant_code: row.responsible_medical_aid_dependant_code.trim(),
      emergency_full_name: row.emergency_full_name.trim(),
      emergency_phone: row.emergency_phone.trim(),
      emergency_relationship: row.emergency_relationship.trim(),
      emergency_email: row.emergency_email.trim(),
      emergency_notes: row.emergency_notes.trim(),
    })),
  }
}

export function downloadPatientImportTemplate() {
  const blob = new Blob([PATIENT_IMPORT_TEMPLATE], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = 'allidesk-patient-import-template.csv'
  link.click()
  URL.revokeObjectURL(url)
}

export function displayPatientImportName(row: Pick<PatientImportValues, 'first_name' | 'last_name'>) {
  return `${row.first_name} ${row.last_name}`.trim() || 'Unnamed patient'
}

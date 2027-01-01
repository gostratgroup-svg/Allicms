export type PatientWorkspaceSection = 'overview' | 'details' | 'accounts' | 'case_management'
export type PatientCaseSection = 'process_notes' | 'session_feedback' | 'history' | 'reports' | 'files'

export type PatientFileLocation = {
  section: PatientWorkspaceSection | null
  caseSection: PatientCaseSection | null
}

const workspaceAliases: Record<string, PatientWorkspaceSection> = {
  overview: 'overview',
  details: 'details',
  personal_details: 'details',
  'personal-details': 'details',
  accounts: 'accounts',
  case_management: 'case_management',
  'case-management': 'case_management',
  casemanagement: 'case_management',
  notes: 'case_management',
  history: 'case_management',
}

const caseAliases: Record<string, PatientCaseSection> = {
  process_notes: 'process_notes',
  'process-notes': 'process_notes',
  processnotes: 'process_notes',
  notes: 'process_notes',
  session_feedback: 'session_feedback',
  'session-feedback': 'session_feedback',
  sessionfeedback: 'session_feedback',
  feedback: 'session_feedback',
  feedback_communication: 'session_feedback',
  'feedback-communication': 'session_feedback',
  feedbackcommunication: 'session_feedback',
  history: 'history',
  reports: 'reports',
  files: 'files',
}

const clinicalCaseSections: PatientCaseSection[] = ['process_notes', 'reports', 'files']

function normalizeKey(value: string | null | undefined) {
  return (value ?? '').trim().toLowerCase().replaceAll(' ', '_').replaceAll('-', '_')
}

function lookupAlias<T extends string>(aliases: Record<string, T>, value: string | null | undefined): T | null {
  if (!value) return null
  const raw = value.trim().toLowerCase()
  return aliases[raw] ?? aliases[normalizeKey(value)] ?? aliases[raw.replaceAll('_', '-')] ?? null
}

export function isClinicalCaseSection(section: PatientCaseSection) {
  return clinicalCaseSections.includes(section)
}

export function defaultCaseSection(canViewClinical: boolean, canViewFeedback = canViewClinical): PatientCaseSection {
  if (canViewClinical) return 'process_notes'
  if (canViewFeedback) return 'session_feedback'
  return 'history'
}

export function visibleCaseSections(canViewClinical: boolean, canViewFeedback = canViewClinical): PatientCaseSection[] {
  const sections: PatientCaseSection[] = []
  if (canViewClinical) sections.push('process_notes')
  if (canViewFeedback) sections.push('session_feedback')
  sections.push('history')
  if (canViewClinical) sections.push('reports', 'files')
  return sections
}

export function resolvePatientFileLocation(input: {
  tab?: string | null
  section?: string | null
  notes?: string | null
  hash?: string | null
}): PatientFileLocation {
  const hash = (input.hash ?? '').replace(/^#/, '')
  const candidates = [input.tab, input.section, input.notes, hash].filter((value): value is string => Boolean(value && value.trim()))

  let section: PatientWorkspaceSection | null = null
  let caseSection: PatientCaseSection | null = lookupAlias(caseAliases, input.notes)

  for (const candidate of candidates) {
    const workspace = lookupAlias(workspaceAliases, candidate)
    const nested = lookupAlias(caseAliases, candidate)
    if (workspace && !section) section = workspace
    if (nested && !caseSection) caseSection = nested
    if (workspace === 'case_management' && nested && nested !== 'process_notes') {
      caseSection = nested
    }
    if (normalizeKey(candidate) === 'notes' && !caseSection) caseSection = 'process_notes'
    if (normalizeKey(candidate) === 'history') caseSection = 'history'
  }

  if (caseSection && !section) section = 'case_management'
  if (section === 'case_management' && !caseSection) caseSection = 'process_notes'

  return { section, caseSection }
}

export function resolveVisiblePatientFileLocation(
  location: PatientFileLocation,
  options: { canViewClinical: boolean; canViewFinance: boolean; canViewFeedback?: boolean },
): PatientFileLocation {
  if (location.section === 'accounts' && !options.canViewFinance) {
    return { section: 'overview', caseSection: null }
  }

  if (location.section !== 'case_management') return location

  const canViewFeedback = options.canViewFeedback ?? options.canViewClinical
  const requested = location.caseSection ?? defaultCaseSection(options.canViewClinical, canViewFeedback)
  if (requested === 'session_feedback' && !canViewFeedback) {
    return { section: 'case_management', caseSection: defaultCaseSection(options.canViewClinical, canViewFeedback) }
  }
  if (!options.canViewClinical && isClinicalCaseSection(requested)) {
    return { section: 'case_management', caseSection: defaultCaseSection(false, canViewFeedback) }
  }

  return { section: 'case_management', caseSection: requested }
}

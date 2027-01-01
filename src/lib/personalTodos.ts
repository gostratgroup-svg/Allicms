export type PersonalTodoLike = {
  id: string
  title: string
  due_date: string | null
  completed_at: string | null
  created_at: string
}

export type PersonalTodoPatientLike = {
  id: string
  first_name: string
  last_name: string
  preferred_name: string | null
  created_at?: string | null
}

export type PersonalTodoInsertInput = {
  tenantId: string
  userId: string
  title: string
  dueDate: string
  patientId: string
}

export function isPersonalTodoOverdue(todo: Pick<PersonalTodoLike, 'due_date' | 'completed_at'>, todayKey: string) {
  return Boolean(!todo.completed_at && todo.due_date && todo.due_date < todayKey)
}

export function sortPersonalTodos<T extends PersonalTodoLike>(todos: T[], todayKey: string) {
  return [...todos].sort((left, right) => {
    const leftOverdue = isPersonalTodoOverdue(left, todayKey) ? 0 : 1
    const rightOverdue = isPersonalTodoOverdue(right, todayKey) ? 0 : 1
    if (leftOverdue !== rightOverdue) return leftOverdue - rightOverdue

    const leftDue = left.due_date ?? '9999-12-31'
    const rightDue = right.due_date ?? '9999-12-31'
    if (leftDue !== rightDue) return leftDue.localeCompare(rightDue)

    return right.created_at.localeCompare(left.created_at)
  })
}

export function openPersonalTodoCount(todos: Array<Pick<PersonalTodoLike, 'completed_at'>>) {
  return todos.filter((todo) => !todo.completed_at).length
}

export function capitalizePatientDisplayName(value: string) {
  return value
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(' ')
}

export function formatPersonalTodoPatientName(patient: PersonalTodoPatientLike | null | undefined) {
  if (!patient) return 'Unknown patient'
  const givenName = patient.preferred_name?.trim() || patient.first_name
  return capitalizePatientDisplayName(`${givenName} ${patient.last_name}`.trim())
}

export function formatPersonalTodoDueChip(dateKey: string) {
  const date = new Date(`${dateKey}T12:00:00Z`)
  if (Number.isNaN(date.getTime())) return dateKey
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
}

export function sortPersonalTodoPatients<T extends PersonalTodoPatientLike>(patients: T[]) {
  return [...patients].sort((left, right) => {
    const leftCreated = left.created_at ?? ''
    const rightCreated = right.created_at ?? ''
    if (leftCreated !== rightCreated) return rightCreated.localeCompare(leftCreated)
    return formatPersonalTodoPatientName(left).localeCompare(formatPersonalTodoPatientName(right))
  })
}

export function filterPersonalTodoPatients<T extends PersonalTodoPatientLike>(patients: T[], query: string) {
  const sorted = sortPersonalTodoPatients(patients)
  const needle = query.trim().toLowerCase()
  if (!needle) return sorted
  return sorted.filter((patient) => formatPersonalTodoPatientName(patient).toLowerCase().includes(needle))
}

export function shouldSubmitPersonalTodoOnEnter(input: {
  key: string
  title: string
  saving?: boolean
  composing?: boolean
}) {
  if (input.key !== 'Enter' || input.composing || input.saving) return false
  return Boolean(input.title.trim())
}

export function buildPersonalTodoInsert(input: PersonalTodoInsertInput) {
  return {
    tenant_id: input.tenantId,
    user_id: input.userId,
    title: input.title.trim(),
    due_date: input.dueDate || null,
    patient_id: input.patientId || null,
  }
}

export function personalTodoSaveErrorMessage(error: unknown) {
  if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string' && error.message.trim()) {
    return error.message
  }
  if (error instanceof Error && error.message.trim()) return error.message
  return 'The personal to-do could not be saved.'
}

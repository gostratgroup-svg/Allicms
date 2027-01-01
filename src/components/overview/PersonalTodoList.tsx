import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import {
  filterPersonalTodoPatients,
  formatPersonalTodoDueChip,
  formatPersonalTodoPatientName,
  isPersonalTodoOverdue,
  personalTodoSaveErrorMessage,
  shouldSubmitPersonalTodoOnEnter,
  sortPersonalTodos,
} from '../../lib/personalTodos'
import { CalendarIcon, CloseIcon, PatientIcon, PlusIcon } from '../icons'
import { Button, StatusBadge } from '../ui'

export type PersonalTodoPatient = {
  id: string
  first_name: string
  last_name: string
  preferred_name: string | null
  created_at?: string | null
}

export type PersonalTodoRow = {
  id: string
  title: string
  due_date: string | null
  patient_id: string | null
  completed_at: string | null
  created_at: string
}

type PersonalTodoListProps = {
  todos: PersonalTodoRow[]
  patients: PersonalTodoPatient[]
  todayKey: string
  saving?: boolean
  previewPatientPickerOpen?: boolean
  onAdd: (input: { title: string; dueDate: string; patientId: string }) => Promise<void> | void
  onToggle: (todo: PersonalTodoRow) => Promise<void> | void
  onEdit: (todo: PersonalTodoRow, input: { title: string; dueDate: string; patientId: string }) => Promise<void> | void
  onDelete: (todo: PersonalTodoRow) => Promise<void> | void
}

export function PersonalTodoList({
  todos,
  patients,
  todayKey,
  saving = false,
  previewPatientPickerOpen = false,
  onAdd,
  onToggle,
  onEdit,
  onDelete,
}: PersonalTodoListProps) {
  const formRef = useRef<HTMLFormElement>(null)
  const dateInputRef = useRef<HTMLInputElement>(null)
  const patientSearchRef = useRef<HTMLInputElement>(null)
  const patientListId = useId()
  const [title, setTitle] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [patientQuery, setPatientQuery] = useState('')
  const [patientId, setPatientId] = useState('')
  const [dateOpen, setDateOpen] = useState(false)
  const [patientOpen, setPatientOpen] = useState(previewPatientPickerOpen)
  const [activePatientIndex, setActivePatientIndex] = useState(0)
  const [saveError, setSaveError] = useState('')
  const [showCompleted, setShowCompleted] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const [editDueDate, setEditDueDate] = useState('')
  const [editPatientId, setEditPatientId] = useState('')
  const [hidingIds, setHidingIds] = useState<string[]>([])

  const patientById = useMemo(() => new Map(patients.map((patient) => [patient.id, patient])), [patients])
  const matchingPatients = useMemo(
    () => filterPersonalTodoPatients(patients, patientQuery),
    [patientQuery, patients],
  )
  const selectedPatient = patientId ? patientById.get(patientId) ?? null : null

  const visibleTodos = useMemo(() => {
    const filtered = todos.filter((todo) => showCompleted || !todo.completed_at || hidingIds.includes(todo.id))
    return sortPersonalTodos(filtered, todayKey)
  }, [hidingIds, showCompleted, todayKey, todos])

  useEffect(() => {
    if (previewPatientPickerOpen) setPatientOpen(true)
  }, [previewPatientPickerOpen])

  useEffect(() => {
    if (dateOpen) dateInputRef.current?.focus()
  }, [dateOpen])

  useEffect(() => {
    if (patientOpen) patientSearchRef.current?.focus()
  }, [patientOpen])

  const resetForm = () => {
    setTitle('')
    setDueDate('')
    setPatientId('')
    setPatientQuery('')
    setDateOpen(false)
    setPatientOpen(false)
    setActivePatientIndex(0)
  }

  const submitNew = async (overrides?: { patientId?: string }) => {
    const nextTitle = title.trim()
    if (!nextTitle || saving) return
    const payload = { title: nextTitle, dueDate, patientId: overrides?.patientId ?? patientId }
    setSaveError('')
    resetForm()
    try {
      await onAdd(payload)
    } catch (error) {
      setTitle(payload.title)
      setDueDate(payload.dueDate)
      setPatientId(payload.patientId)
      setSaveError(personalTodoSaveErrorMessage(error))
    }
  }

  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    void submitNew()
  }

  const handleQuickAddKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (!shouldSubmitPersonalTodoOnEnter({
      key: event.key,
      title,
      saving,
      composing: event.nativeEvent.isComposing,
    })) return
    event.preventDefault()
    formRef.current?.requestSubmit()
  }

  const choosePatient = (patient: PersonalTodoPatient) => {
    setPatientId(patient.id)
    setPatientQuery('')
    setPatientOpen(false)
    setActivePatientIndex(0)
  }

  const handlePatientKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setPatientOpen(true)
      setActivePatientIndex((current) => matchingPatients.length === 0 ? 0 : (current + 1) % matchingPatients.length)
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      setPatientOpen(true)
      setActivePatientIndex((current) => matchingPatients.length === 0 ? 0 : (current - 1 + matchingPatients.length) % matchingPatients.length)
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      setPatientOpen(false)
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      const highlighted = patientOpen ? matchingPatients[activePatientIndex] : undefined
      if (highlighted && !title.trim()) {
        choosePatient(highlighted)
        return
      }
      const nextPatientId = highlighted && patientQuery.trim() ? highlighted.id : patientId
      if (highlighted && patientQuery.trim()) choosePatient(highlighted)
      void submitNew({ patientId: nextPatientId })
    }
  }

  const startEdit = (todo: PersonalTodoRow) => {
    setEditingId(todo.id)
    setEditTitle(todo.title)
    setEditDueDate(todo.due_date ?? '')
    setEditPatientId(todo.patient_id ?? '')
  }

  return (
    <div className="overview-personal-todos">
      <form ref={formRef} className="overview-personal-add" onSubmit={handleFormSubmit}>
        <div className="overview-personal-title-row">
          <input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            onKeyDown={handleQuickAddKeyDown}
            placeholder="Add a to-do and press Enter"
            aria-label="New personal to-do"
            disabled={saving}
          />
          <button type="submit" className="overview-personal-icon-button is-add" aria-label="Add to-do" disabled={saving || !title.trim()}>
            <PlusIcon size={16} />
          </button>
        </div>

        <div className="overview-personal-meta-row">
          {dueDate && (
            <span className="overview-personal-chip">
              {formatPersonalTodoDueChip(dueDate)}
              <button type="button" aria-label="Clear due date" onClick={() => setDueDate('')}>
                <CloseIcon size={12} />
              </button>
            </span>
          )}
          {selectedPatient && (
            <span className="overview-personal-chip">
              {formatPersonalTodoPatientName(selectedPatient)}
              <button
                type="button"
                aria-label="Clear linked patient"
                onClick={() => {
                  setPatientId('')
                  setPatientQuery('')
                }}
              >
                <CloseIcon size={12} />
              </button>
            </span>
          )}
          <div className="overview-personal-date-picker">
            <button
              type="button"
              className="overview-personal-icon-button"
              aria-label="Choose due date"
              aria-expanded={dateOpen}
              disabled={saving}
              onClick={() => {
                setPatientOpen(false)
                setDateOpen((current) => !current)
              }}
            >
              <CalendarIcon size={15} />
            </button>
            {dateOpen && (
              <div className="overview-personal-popover" role="dialog" aria-label="Due date">
                <input
                  ref={dateInputRef}
                  type="date"
                  value={dueDate}
                  onChange={(event) => {
                    setDueDate(event.target.value)
                    if (event.target.value) setDateOpen(false)
                  }}
                  onKeyDown={handleQuickAddKeyDown}
                  aria-label="Optional due date"
                  disabled={saving}
                />
              </div>
            )}
          </div>
          <div className="overview-personal-patient-picker">
            <button
              type="button"
              className="overview-personal-icon-button"
              aria-label="Link patient"
              aria-expanded={patientOpen}
              aria-controls={patientListId}
              disabled={saving}
              onClick={() => {
                setDateOpen(false)
                setPatientOpen((current) => !current)
                setActivePatientIndex(0)
              }}
            >
              <PatientIcon size={15} />
            </button>
          </div>
        </div>
        {patientOpen && (
          <div className="overview-personal-patient-dropdown">
            <input
              ref={patientSearchRef}
              value={patientQuery}
              onChange={(event) => {
                setPatientQuery(event.target.value)
                setPatientId('')
                setPatientOpen(true)
                setActivePatientIndex(0)
              }}
              onKeyDown={handlePatientKeyDown}
              placeholder="Search patients"
              role="combobox"
              aria-label="Search patients"
              aria-expanded={patientOpen}
              aria-controls={patientListId}
              aria-autocomplete="list"
              aria-activedescendant={matchingPatients[activePatientIndex] ? `${patientListId}-option-${activePatientIndex}` : undefined}
              disabled={saving}
            />
            <div id={patientListId} className="overview-personal-patient-options" role="listbox" aria-label="Patients">
              {matchingPatients.map((patient, index) => (
                <button
                  id={`${patientListId}-option-${index}`}
                  className={activePatientIndex === index ? 'active' : ''}
                  type="button"
                  role="option"
                  aria-selected={patientId === patient.id}
                  key={patient.id}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setActivePatientIndex(index)}
                  onClick={() => choosePatient(patient)}
                >
                  {formatPersonalTodoPatientName(patient)}
                </button>
              ))}
              {matchingPatients.length === 0 && <p>No matching patients</p>}
            </div>
          </div>
        )}
        {saveError && <p className="overview-personal-error" role="alert">{saveError}</p>}
      </form>

      <div className="overview-personal-toolbar">
        <button type="button" className="overview-personal-toggle" onClick={() => setShowCompleted((current) => !current)}>
          {showCompleted ? 'Hide completed' : 'Show completed'}
        </button>
      </div>

      {visibleTodos.length ? (
        <div className="overview-personal-items" role="list">
          {visibleTodos.map((todo) => {
            const overdue = isPersonalTodoOverdue(todo, todayKey)
            const patient = todo.patient_id ? patientById.get(todo.patient_id) : null
            const hiding = hidingIds.includes(todo.id)
            if (editingId === todo.id) {
              return (
                <form
                  className="overview-personal-item is-editing"
                  key={todo.id}
                  onSubmit={(event) => {
                    event.preventDefault()
                    void onEdit(todo, { title: editTitle, dueDate: editDueDate, patientId: editPatientId })
                    setEditingId(null)
                  }}
                >
                  <input value={editTitle} onChange={(event) => setEditTitle(event.target.value)} aria-label="Edit to-do title" />
                  <input type="date" value={editDueDate} onChange={(event) => setEditDueDate(event.target.value)} aria-label="Edit due date" />
                  <select value={editPatientId} onChange={(event) => setEditPatientId(event.target.value)} aria-label="Edit linked patient">
                    <option value="">No patient</option>
                    {patients.map((item) => (
                      <option value={item.id} key={item.id}>{formatPersonalTodoPatientName(item)}</option>
                    ))}
                  </select>
                  <Button type="submit" disabled={saving || !editTitle.trim()}>Save</Button>
                  <Button variant="ghost" onClick={() => setEditingId(null)}>Cancel</Button>
                </form>
              )
            }

            return (
              <article className={`overview-personal-item ${todo.completed_at || hiding ? 'is-complete' : ''} ${overdue ? 'is-overdue' : ''}`.trim()} key={todo.id} role="listitem">
                <label>
                  <input
                    type="checkbox"
                    checked={Boolean(todo.completed_at) || hiding}
                    disabled={saving}
                    onChange={() => {
                      if (!todo.completed_at) {
                        setHidingIds((current) => [...current, todo.id])
                        window.setTimeout(() => {
                          setHidingIds((current) => current.filter((id) => id !== todo.id))
                        }, 420)
                      }
                      void onToggle(todo)
                    }}
                  />
                  <span>
                    <strong>{todo.title}</strong>
                    <span className="overview-personal-item-chips">
                      {todo.due_date && <span className="overview-personal-chip is-static">{formatPersonalTodoDueChip(todo.due_date)}</span>}
                      {patient && <span className="overview-personal-chip is-static">{formatPersonalTodoPatientName(patient)}</span>}
                      {!todo.due_date && !patient && <small>No due date</small>}
                    </span>
                  </span>
                </label>
                {overdue && <StatusBadge tone="danger">Overdue</StatusBadge>}
                <div className="overview-personal-actions">
                  <button type="button" onClick={() => startEdit(todo)}>Edit</button>
                  <button type="button" onClick={() => void onDelete(todo)}>Delete</button>
                </div>
              </article>
            )
          })}
        </div>
      ) : (
        <p className="overview-todo-empty">{showCompleted ? 'No personal to-dos yet' : 'Nothing on your list'}</p>
      )}
    </div>
  )
}

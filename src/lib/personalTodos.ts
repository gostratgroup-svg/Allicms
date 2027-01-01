export type PersonalTodoLike = {
  id: string
  title: string
  due_date: string | null
  completed_at: string | null
  created_at: string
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

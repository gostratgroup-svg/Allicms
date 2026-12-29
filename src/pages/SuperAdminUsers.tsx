import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ErrorState, LoadingState } from '../components/UiState'
import { Button, Card, SearchBar, StatusBadge } from '../components/ui'
import { listSuperAdminUsers, type SuperAdminPlatformUser } from '../lib/superAdmin'

export function SuperAdminUsersPage() {
  const [users, setUsers] = useState<SuperAdminPlatformUser[]>([])
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const loadUsers = async () => {
    setLoading(true)
    setError('')
    try {
      setUsers(await listSuperAdminUsers())
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Platform users could not be loaded.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadUsers()
  }, [])

  const filteredUsers = useMemo(() => {
    const searchValue = query.trim().toLowerCase()
    return users.filter((user) => {
      if (statusFilter === 'active' && !user.is_active) return false
      if (statusFilter === 'inactive' && user.is_active) return false
      if (!searchValue) return true
      return [user.full_name, user.email, user.role_label, user.practice_name]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(searchValue)
    })
  }, [query, statusFilter, users])

  return (
    <div className="super-admin-console">
      <header className="super-admin-page-header">
        <div>
          <p>Platform</p>
          <h2>Users</h2>
          <span>See staff across practices, including name, email, role, practice, and access status.</span>
        </div>
      </header>

      <Card className="super-admin-toolbar-card">
        <div className="super-admin-console-toolbar">
          <SearchBar label="Search users" value={query} placeholder="Search by name, email, role, or practice" onChange={setQuery} />
          <label className="super-admin-filter">
            <span>Status</span>
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
              <option value="all">All statuses</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </label>
        </div>
      </Card>

      {loading && <LoadingState title="Loading users" description="Checking Super Admin access and loading platform users." />}
      {!loading && error && (
        <ErrorState
          title="Users unavailable"
          description={error}
          actions={<Button onClick={() => void loadUsers()}>Try again</Button>}
        />
      )}
      {!loading && !error && filteredUsers.length === 0 && (
        <Card>
          <p className="super-admin-empty">No users match this search.</p>
        </Card>
      )}
      {!loading && !error && filteredUsers.length > 0 && (
        <Card className="super-admin-list-card">
          <div className="super-admin-user-list" role="table" aria-label="Platform users">
            <div className="super-admin-user-list-head" role="row">
              <span>Name</span>
              <span>Email</span>
              <span>Role</span>
              <span>Practice</span>
              <span>Status</span>
            </div>
            {filteredUsers.map((user) => (
              <div className="super-admin-user-row" key={user.membership_id} role="row">
                <strong>{user.full_name}</strong>
                <span>{user.email || 'No email'}</span>
                <span>{user.role_label}</span>
                {user.tenant_id ? (
                  <Link to={`/super-admin/tenants/${user.tenant_id}`}>{user.practice_name}</Link>
                ) : (
                  <span>{user.practice_name}</span>
                )}
                <StatusBadge tone={user.is_active ? 'success' : 'warning'}>{user.is_active ? 'Active' : 'Inactive'}</StatusBadge>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  )
}

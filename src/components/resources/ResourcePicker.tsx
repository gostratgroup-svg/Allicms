import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '../../auth/AuthContext'
import { EmptyState, ErrorState, LoadingState } from '../UiState'
import { Button, SearchBar, StatusBadge } from '../ui'
import { loadPracticeResources } from '../../lib/resourcesClient'
import {
  RESOURCE_TYPE_LABELS,
  fictionalPracticeResources,
  filterResources,
  resourceFilterTypes,
  toShareableResource,
  type PracticeResource,
  type ResourceType,
  type ShareableResource,
} from '../../lib/resources'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'

type ResourcePickerProps = {
  selectedIds?: string[]
  onChange: (resources: ShareableResource[]) => void
  fixtureMode?: boolean
}

export function ResourcePicker({ selectedIds, onChange, fixtureMode = false }: ResourcePickerProps) {
  const { activeTenant } = useAuth()
  const [resources, setResources] = useState<PracticeResource[]>([])
  const [query, setQuery] = useState('')
  const [typeFilter, setTypeFilter] = useState<ResourceType | 'all'>('all')
  const [chosenIds, setChosenIds] = useState<string[]>(selectedIds ?? [])
  const selectedKey = selectedIds?.join(',') ?? null
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')

  useEffect(() => {
    if (selectedKey === null) return
    setChosenIds(selectedKey ? selectedKey.split(',') : [])
  }, [selectedKey])

  useEffect(() => {
    let isMounted = true

    async function load() {
      setLoading(true)
      setLoadError('')

      if (fixtureMode) {
        if (!isMounted) return
        setResources(fictionalPracticeResources().filter((resource) => resource.is_active))
        setLoading(false)
        return
      }

      if (!activeTenant?.id || !supabase || !isSupabaseConfigured) {
        if (!isMounted) return
        setResources([])
        setLoadError('Resources are unavailable until a practice workspace is selected.')
        setLoading(false)
        return
      }

      try {
        const rows = await loadPracticeResources(supabase, activeTenant.id)
        if (!isMounted) return
        setResources(rows.filter((resource) => resource.is_active))
      } catch (error) {
        if (!isMounted) return
        setLoadError(error instanceof Error ? error.message : 'Resources could not be loaded.')
        setResources([])
      } finally {
        if (isMounted) setLoading(false)
      }
    }

    void load()
    return () => {
      isMounted = false
    }
  }, [activeTenant?.id, fixtureMode])

  const visibleResources = useMemo(
    () => filterResources(resources, { query, type: typeFilter, status: 'active' }),
    [query, resources, typeFilter],
  )
  const typeOptions = useMemo(() => resourceFilterTypes(resources), [resources])

  const emitChange = (nextIds: string[]) => {
    setChosenIds(nextIds)
    const chosen = resources
      .filter((resource) => nextIds.includes(resource.id))
      .map((resource) => toShareableResource(resource))
    onChange(chosen)
  }

  const toggleResource = (resourceId: string) => {
    const nextIds = chosenIds.includes(resourceId)
      ? chosenIds.filter((id) => id !== resourceId)
      : [...chosenIds, resourceId]
    emitChange(nextIds)
  }

  if (loading) {
    return <LoadingState title="Loading resources" description="Preparing the practice resource library." />
  }

  if (loadError) {
    return <ErrorState title="Resources unavailable" description={loadError} />
  }

  return (
    <div className="resource-picker">
      <div className="resource-toolbar">
        <SearchBar
          label="Search resources"
          value={query}
          placeholder="Search title, tag or category"
          onChange={setQuery}
        />
        <label className="resource-filter">
          <span>Type</span>
          <select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value as ResourceType | 'all')}>
            <option value="all">All types</option>
            {typeOptions.map((type) => (
              <option value={type} key={type}>{RESOURCE_TYPE_LABELS[type]}</option>
            ))}
          </select>
        </label>
      </div>

      {visibleResources.length === 0 ? (
        <EmptyState title="No matching resources" description="Try another search, or add resources in the Resources library first." />
      ) : (
        <ul className="resource-picker-list">
          {visibleResources.map((resource) => {
            const checked = chosenIds.includes(resource.id)
            return (
              <li key={resource.id}>
                <label className={`resource-picker-item${checked ? ' is-selected' : ''}`}>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleResource(resource.id)}
                  />
                  <span>
                    <strong>{resource.title}</strong>
                    <small>{resource.description || resource.category || 'Practice resource'}</small>
                  </span>
                  <StatusBadge tone="info">{RESOURCE_TYPE_LABELS[resource.resource_type]}</StatusBadge>
                </label>
              </li>
            )
          })}
        </ul>
      )}

      <div className="resource-picker-footer">
        <span>{chosenIds.length} selected</span>
        <Button variant="secondary" onClick={() => emitChange([])} disabled={!chosenIds.length}>Clear</Button>
      </div>
    </div>
  )
}

import { useEffect, useState } from 'react'
import { useAuth } from '../auth/AuthContext'
import { getPracticeTimeZone } from '../lib/overview'
import { loadTodayWrapUpQueue, wrapUpTodayButtonLabel } from '../lib/todayWrapUpQueue'
import { Button } from './ui'

type WrapUpTodayButtonProps = {
  onClick: () => void
  className?: string
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
  previewCount?: number
  reloadKey?: number
}

export function WrapUpTodayButton({
  onClick,
  className,
  variant = 'primary',
  previewCount,
  reloadKey = 0,
}: WrapUpTodayButtonProps) {
  const { activeTenant } = useAuth()
  const previewMode = previewCount !== undefined
  const [count, setCount] = useState(previewCount ?? 0)

  useEffect(() => {
    if (previewMode) {
      setCount(previewCount ?? 0)
      return
    }
    if (!activeTenant?.id) {
      setCount(0)
      return
    }
    let cancelled = false
    void loadTodayWrapUpQueue(activeTenant.id, getPracticeTimeZone(activeTenant.time_zone))
      .then((items) => {
        if (!cancelled) setCount(items.length)
      })
      .catch(() => {
        if (!cancelled) setCount(0)
      })
    return () => {
      cancelled = true
    }
  }, [activeTenant?.id, activeTenant?.time_zone, previewCount, previewMode, reloadKey])

  if (count <= 0) return null

  return (
    <Button className={className} variant={variant} onClick={onClick}>
      {wrapUpTodayButtonLabel(count)}
    </Button>
  )
}

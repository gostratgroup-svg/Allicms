import { formatSidebarDateTime } from '../lib/greeting'
import { useNow } from '../lib/useNow'

type SidebarPracticeClockProps = {
  practiceName: string
  timeZone: string
}

export function SidebarPracticeClock({ practiceName, timeZone }: SidebarPracticeClockProps) {
  const now = useNow(60_000)
  const stamp = formatSidebarDateTime(new Date(now), timeZone)

  return (
    <div className="sidebar-practice-clock">
      <strong>{practiceName}</strong>
      <time dateTime={new Date(now).toISOString()}>{stamp}</time>
    </div>
  )
}

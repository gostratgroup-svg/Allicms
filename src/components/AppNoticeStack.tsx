import { StaffGreeting } from './StaffGreeting'
import { TopbarNotice } from './TopbarNotice'
import type { AppNotice } from '../lib/appNotice'

type AppNoticeStackProps = {
  notices: AppNotice[]
  firstName: string
  timeZone: string
  showGreeting: boolean
  onDismissNotice: (id: string) => void
}

export function AppNoticeStack({
  notices,
  firstName,
  timeZone,
  showGreeting,
  onDismissNotice,
}: AppNoticeStackProps) {
  const hasNotices = notices.length > 0

  return (
    <div className="app-notice-stack" aria-live="polite">
      {hasNotices
        ? notices.map((notice) => (
            <TopbarNotice
              key={notice.id ?? `${notice.tone}:${notice.message}`}
              notice={notice}
              onDismiss={() => onDismissNotice(notice.id ?? '')}
            />
          ))
        : showGreeting
          ? <StaffGreeting firstName={firstName} timeZone={timeZone} />
          : null}
    </div>
  )
}

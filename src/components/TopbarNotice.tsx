import { CloseButton } from './CloseButton'
import type { AppNotice } from '../lib/appNotice'

type TopbarNoticeProps = {
  notice: AppNotice
  onDismiss: () => void
}

export function TopbarNotice({ notice, onDismiss }: TopbarNoticeProps) {
  return (
    <div className={`topbar-notice ${notice.tone}`} role={notice.tone === 'error' || notice.tone === 'warning' ? 'alert' : 'status'}>
      <span>{notice.message}</span>
      <CloseButton size="sm" label="Dismiss notice" title="Dismiss" onClick={onDismiss} />
    </div>
  )
}

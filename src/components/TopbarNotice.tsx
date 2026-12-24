import { CloseIcon } from './icons'
import type { AppNotice } from '../lib/appNotice'

type TopbarNoticeProps = {
  notice: AppNotice | null
  onDismiss: () => void
}

export function TopbarNotice({ notice, onDismiss }: TopbarNoticeProps) {
  if (!notice) return null

  return (
    <div className={`topbar-notice ${notice.tone}`} role={notice.tone === 'error' ? 'alert' : 'status'}>
      <span>{notice.message}</span>
      <button type="button" onClick={onDismiss} aria-label="Close" title="Dismiss">
        <CloseIcon size={14} />
      </button>
    </div>
  )
}

export type AppNoticeTone = 'success' | 'error'

export type AppNotice = {
  id?: string
  message: string
  tone: AppNoticeTone
}

export const appNoticeEventName = 'allidesk:notice'

export function createAppNoticeId() {
  return `notice-${Date.now()}-${Math.random().toString(16).slice(2)}`
}

export function publishAppNotice(notice: AppNotice) {
  window.dispatchEvent(new CustomEvent<AppNotice>(appNoticeEventName, { detail: notice }))
}

export function showSuccessNotice(message: string) {
  publishAppNotice({ message, tone: 'success' })
}

export function showErrorNotice(message: string) {
  publishAppNotice({ message, tone: 'error' })
}

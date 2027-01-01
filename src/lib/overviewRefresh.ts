export const OVERVIEW_REFRESH_EVENT = 'allidesk-refresh-overview'
export const OVERVIEW_REFRESH_STATE_EVENT = 'allidesk-overview-refresh-state'

let inflight = 0

function emitRefreshState() {
  window.dispatchEvent(new CustomEvent(OVERVIEW_REFRESH_STATE_EVENT, {
    detail: { refreshing: inflight > 0 },
  }))
}

export function beginOverviewRefresh() {
  inflight += 1
  emitRefreshState()
}

export function endOverviewRefresh() {
  inflight = Math.max(0, inflight - 1)
  emitRefreshState()
}

import { useState } from 'react'
import { OVERVIEW_REFRESH_EVENT } from '../../lib/overviewRefresh'
import { WrapUpTodayButton } from '../WrapUpTodayButton'
import { WrapUpTodayQueue } from '../WrapUpTodayQueue'

type OverviewWrapUpActionProps = {
  previewCount?: number
}

export function OverviewWrapUpAction({ previewCount }: OverviewWrapUpActionProps) {
  const [open, setOpen] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)

  const refreshOverview = () => {
    setReloadKey((current) => current + 1)
    if (previewCount === undefined) window.dispatchEvent(new Event(OVERVIEW_REFRESH_EVENT))
  }

  return (
    <>
      <WrapUpTodayButton
        className="overview-wrap-up-today"
        previewCount={previewCount}
        reloadKey={reloadKey}
        onClick={() => setOpen(true)}
      />
      {open && (
        <WrapUpTodayQueue
          onClose={() => {
            setOpen(false)
            refreshOverview()
          }}
          onQueueChange={refreshOverview}
        />
      )}
    </>
  )
}

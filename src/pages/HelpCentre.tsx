import { useEffect, useMemo, useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { Card, SearchBar } from '../components/ui'
import { helpGuides, type HelpGuide } from '../help/guides'
import { filterHelpGuides, groupHelpGuides } from '../help/searchGuides'
import { formatWhatsNewDate, groupWhatsNewByDate, whatsNewStorageKey } from '../help/whatsNew'
import { whatsNewFeed } from '../help/whatsNewFeed'
import { HelpSupportPage } from './HelpSupport'

export function HelpCentrePage() {
  const location = useLocation()
  const showWhatsNew = location.pathname === '/help/whats-new' || location.pathname.startsWith('/help/whats-new/')
  const showSupport = location.pathname === '/help/support' || location.pathname.startsWith('/help/support/')

  return (
    <div className="help-centre">
      <nav className="help-centre-tabs" aria-label="Help centre">
        <NavLink to="/help" end className={({ isActive }) => (isActive ? 'active' : '')}>Guides</NavLink>
        <NavLink to="/help/whats-new" className={({ isActive }) => (isActive ? 'active' : '')}>What&apos;s new</NavLink>
        <NavLink to="/help/support" className={({ isActive }) => (isActive || showSupport ? 'active' : '')}>Ask AlliDesk</NavLink>
      </nav>
      {showSupport ? <HelpSupportPage /> : showWhatsNew ? <WhatsNewFeed /> : <HelpGuides />}
    </div>
  )
}

function HelpGuides() {
  const [query, setQuery] = useState('')
  const [openGuideId, setOpenGuideId] = useState<string | null>(helpGuides[0]?.id ?? null)
  const visibleGuides = useMemo(() => filterHelpGuides(helpGuides, query), [query])
  const groups = useMemo(() => groupHelpGuides(visibleGuides), [visibleGuides])

  return (
    <>
      <Card className="help-centre-intro">
        <div>
          <span>Resource Library</span>
          <h2>How it works</h2>
          <p>Short guides for bookings, sessions, patients, notifications, finance and practice setup. Forms, Patient Link and session wrap-up are covered in the guides below.</p>
        </div>
        <SearchBar
          label="Search Guides"
          value={query}
          placeholder="Search bookings, invoices, flags…"
          onChange={setQuery}
        />
      </Card>

      {groups.length === 0 ? (
        <Card className="help-centre-empty">
          <strong>No Guides Match That Search</strong>
          <p>Try a word such as booking, invoice, Patient Link or VAT.</p>
        </Card>
      ) : (
        groups.map((group) => (
          <section className="help-topic" key={group.topic} aria-labelledby={`help-topic-${group.topic}`}>
            <h3 id={`help-topic-${group.topic}`}>{group.topic}</h3>
            <div className="help-guide-list">
              {group.guides.map((guide) => (
                <HelpGuideCard
                  guide={guide}
                  key={guide.id}
                  open={openGuideId === guide.id}
                  onToggle={() => setOpenGuideId((current) => (current === guide.id ? null : guide.id))}
                />
              ))}
            </div>
          </section>
        ))
      )}
    </>
  )
}

function WhatsNewFeed() {
  const { user } = useAuth()
  const groups = useMemo(() => groupWhatsNewByDate(whatsNewFeed.entries), [])

  useEffect(() => {
    if (!user?.id) return
    window.localStorage.setItem(whatsNewStorageKey(user.id), new Date().toISOString())
    window.dispatchEvent(new Event('allidesk-whats-new-seen'))
  }, [user?.id])

  return (
    <>
      <Card className="help-centre-intro help-whats-new-intro">
        <div>
          <span>Practice updates</span>
          <h2>What&apos;s new</h2>
          <p>Recent changes for the practice, newest first. Each note says what you can now do, why it helps, and how to do it.</p>
        </div>
      </Card>

      {groups.length === 0 ? (
        <Card className="help-centre-empty">
          <strong>No updates to show</strong>
          <p>New practice changes will appear here after they go live.</p>
        </Card>
      ) : (
        groups.map((group) => (
          <section className="help-topic" key={group.date} aria-labelledby={`whats-new-${group.date}`}>
            <h3 id={`whats-new-${group.date}`}>{formatWhatsNewDate(group.date)}</h3>
            <div className="help-guide-list">
              {group.entries.map((entry) => (
                <Card className="help-whats-new-card" key={entry.pr}>
                  <span className="help-whats-new-area">{entry.area}</span>
                  <strong>{entry.title}</strong>
                  <p>{entry.description}</p>
                  <p className="help-whats-new-howto">How to do it:</p>
                  <ol className="help-whats-new-steps">
                    {entry.steps.map((step) => (
                      <li key={step}>{step}</li>
                    ))}
                  </ol>
                </Card>
              ))}
            </div>
          </section>
        ))
      )}
    </>
  )
}

function HelpGuideCard({
  guide,
  open,
  onToggle,
}: {
  guide: HelpGuide
  open: boolean
  onToggle: () => void
}) {
  return (
    <Card className={`help-guide-card${open ? ' is-open' : ''}`}>
      <button
        type="button"
        className="help-guide-toggle"
        aria-expanded={open}
        aria-controls={`help-guide-${guide.id}`}
        onClick={onToggle}
      >
        <span>
          <strong>{guide.title}</strong>
          <small>{guide.summary}</small>
        </span>
        <span className="help-guide-chevron" aria-hidden="true" />
      </button>

      {open && (
        <div className="help-guide-body" id={`help-guide-${guide.id}`}>
          <HelpGuideMedia guide={guide} />
          <ol className="help-guide-steps">
            {guide.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </div>
      )}
    </Card>
  )
}

const helpRecording = import.meta.env.DEV && import.meta.env.VITE_HELP_RECORDING === '1'

function HelpGuideMedia({ guide }: { guide: HelpGuide }) {
  if (guide.media.kind === 'screenshots') {
    return (
      <div className="help-guide-screenshots">
        {guide.media.frames.map((frame) => (
          <figure key={frame.src}>
            <img src={frame.src} alt={frame.caption} />
            <figcaption>{frame.caption}</figcaption>
          </figure>
        ))}
      </div>
    )
  }

  if (helpRecording) {
    return (
      <img
        className="help-guide-video"
        src={guide.media.poster}
        alt=""
      />
    )
  }

  return (
    <video
      className="help-guide-video"
      controls
      playsInline
      muted
      preload="metadata"
      poster={guide.media.poster}
    >
      <source src={guide.media.src} type="video/mp4" />
    </video>
  )
}

import { useMemo, useState } from 'react'
import { Card, SearchBar } from '../components/ui'
import { helpGuides, type HelpGuide } from '../help/guides'
import { filterHelpGuides, groupHelpGuides } from '../help/searchGuides'

export function HelpCentrePage() {
  const [query, setQuery] = useState('')
  const [openGuideId, setOpenGuideId] = useState<string | null>(helpGuides[0]?.id ?? null)
  const visibleGuides = useMemo(() => filterHelpGuides(helpGuides, query), [query])
  const groups = useMemo(() => groupHelpGuides(visibleGuides), [visibleGuides])

  return (
    <div className="help-centre">
      <Card className="help-centre-intro">
        <div>
          <span>Resource Library</span>
          <h2>How AlliDesk Works</h2>
          <p>Short guides for bookings, sessions, patients, notifications, finance and practice setup.</p>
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
    </div>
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

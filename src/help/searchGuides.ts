import type { HelpGuide } from './guides.ts'

function normalise(value: string) {
  return value.trim().toLowerCase()
}

export function guideMatchesQuery(guide: HelpGuide, query: string) {
  const needle = normalise(query)
  if (!needle) return true

  const haystack = [
    guide.topic,
    guide.title,
    guide.summary,
    ...guide.keywords,
    ...guide.steps,
  ]
    .join(' ')
    .toLowerCase()

  return needle.split(/\s+/).every((part) => haystack.includes(part))
}

export function filterHelpGuides(guides: HelpGuide[], query: string) {
  return guides.filter((guide) => guideMatchesQuery(guide, query))
}

export function groupHelpGuides(guides: HelpGuide[]) {
  const groups: Array<{ topic: string; guides: HelpGuide[] }> = []

  guides.forEach((guide) => {
    const existing = groups.find((group) => group.topic === guide.topic)
    if (existing) {
      existing.guides.push(guide)
      return
    }
    groups.push({ topic: guide.topic, guides: [guide] })
  })

  return groups
}

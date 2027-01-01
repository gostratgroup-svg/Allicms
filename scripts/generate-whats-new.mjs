import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const repo = 'gostratgroup-svg/Allicms'
const areas = ['Bookings', 'Patients', 'Finance', 'Resources', 'Practice', 'Patient Link']

export function pullRequestNumber(subject) {
  const match = String(subject ?? '').match(/\(#(\d+)\)\s*$/)
  return match ? Number(match[1]) : null
}

export function cleanTitle(subject) {
  return String(subject ?? '')
    .replace(/\s*\(#\d+(?:\s*\+\s*#\d+)*\)/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function firstParagraph(body) {
  const cleaned = String(body ?? '')
    .split('\n')
    .filter((line) => !/^\s*co-authored-by:/i.test(line))
    .join('\n')
    .trim()
  if (!cleaned) return ''
  const paragraph = cleaned.split(/\n\s*\n/)[0] ?? ''
  return paragraph
    .replace(/^#+\s*/, '')
    .replace(/^[-*]\s+/, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function isTechnicalChange(subject, body = '', labels = []) {
  const title = cleanTitle(subject)
  const labelText = labels.map((label) => String(label).toLowerCase()).join(' ')
  if (/\b(ci|chore|deps|dependencies|test-only)\b/.test(labelText)) return true
  if (/^(ci|chore|deps|build|test)(\b|:|\()/i.test(title)) return true
  if (/\b(test-only|tests only|dependency bump|dependencies)\b/i.test(title)) return true
  if (/\btest-only\b/i.test(String(body))) return true
  return false
}

export function inferArea(title, description) {
  const text = `${title} ${description}`.toLowerCase()
  if (text.includes('patient link')) return 'Patient Link'
  if (/\b(invoice|payment|statement|finance|vat|billing)\b/.test(text)) return 'Finance'
  if (/\b(resource|document)\b/.test(text)) return 'Resources'
  if (/\b(booking|calendar|session|wrap-up|appointment)\b/.test(text)) return 'Bookings'
  if (/\b(patient|case management|onboarding|guardian)\b/.test(text)) return 'Patients'
  return 'Practice'
}

export function curatedOverride(override) {
  if (!override || override.hidden) return null
  const title = String(override.title ?? '').trim()
  const description = String(override.description ?? '').trim()
  const steps = Array.isArray(override.steps)
    ? override.steps.map((step) => String(step ?? '').trim()).filter(Boolean)
    : []
  const area = areas.includes(override.area) ? override.area : null
  if (!title.startsWith('You can now ') || !description || !area || steps.length < 1 || steps.length > 4) {
    return null
  }
  return { title, description, steps, area }
}

export function applyOverrides(entries, overrides) {
  return entries.flatMap((entry) => {
    const curated = curatedOverride(overrides?.[String(entry.pr)])
    if (!curated) return []
    return [{
      pr: entry.pr,
      mergedAt: entry.mergedAt,
      title: curated.title,
      description: curated.description,
      steps: curated.steps,
      area: curated.area,
    }]
  })
}

export function buildEntries(rawEntries, overrides, warn = console.warn) {
  const visible = []
  for (const entry of rawEntries) {
    if (!entry.pr) continue
    const override = overrides?.[String(entry.pr)]
    if (override?.hidden) continue
    if (!override && isTechnicalChange(entry.subject ?? entry.title, entry.body ?? entry.description ?? '', entry.labels ?? [])) {
      continue
    }
    const curated = curatedOverride(override)
    if (!curated) {
      warn(`What's new: leaving out pull request ${entry.pr} because it has no curated staff entry`)
      continue
    }
    visible.push({
      pr: entry.pr,
      mergedAt: toIsoTimestamp(entry.mergedAt),
      title: curated.title,
      description: curated.description,
      steps: curated.steps,
      area: curated.area,
    })
  }
  return visible.sort(compareNewest)
}

export function toIsoTimestamp(value) {
  const parsed = Date.parse(String(value ?? ''))
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : String(value ?? '')
}

function compareNewest(left, right) {
  return Date.parse(right.mergedAt) - Date.parse(left.mergedAt) || right.pr - left.pr
}

function readJson(relativePath, fallback) {
  try {
    return JSON.parse(readFileSync(path.join(root, relativePath), 'utf8'))
  } catch {
    return fallback
  }
}

function git(args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}

function mainRef() {
  for (const ref of ['origin/main', 'main']) {
    try {
      git(['rev-parse', '--verify', ref])
      return ref
    } catch {
      // Try the next ref. A shallow Vercel clone may not have main.
    }
  }
  return null
}

function isShallow() {
  try {
    return git(['rev-parse', '--is-shallow-repository']) === 'true'
  } catch {
    return true
  }
}

function readGitEntries() {
  const ref = mainRef()
  if (!ref || isShallow()) return null
  const log = git(['log', ref, '--first-parent', '--pretty=format:%cI%x1f%s%x1f%b%x1e'])
  if (!log) return null
  const entries = []
  for (const record of log.split('\x1e')) {
    const [mergedAt, subject, body] = record.replace(/^\n/, '').split('\x1f')
    const pr = pullRequestNumber(subject)
    if (!pr || !mergedAt) continue
    entries.push({ pr, mergedAt, subject, body: body ?? '' })
  }
  return entries.length > 0 ? entries : null
}

async function readGitHubEntries() {
  const entries = []
  for (let page = 1; page <= 5; page += 1) {
    const url = `https://api.github.com/repos/${repo}/pulls?state=closed&base=main&per_page=100&page=${page}`
    const response = await fetch(url, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'allidesk-whats-new',
      },
    })
    if (response.status === 403 || response.status === 429) {
      const detail = await response.text()
      const error = new Error(`GitHub rate limit: ${response.status} ${detail.slice(0, 180)}`)
      error.rateLimited = true
      throw error
    }
    if (!response.ok) throw new Error(`GitHub pulls request failed: ${response.status}`)
    const pulls = await response.json()
    if (!Array.isArray(pulls) || pulls.length === 0) break
    for (const pull of pulls) {
      if (!pull?.merged_at || pull.base?.ref !== 'main') continue
      entries.push({
        pr: pull.number,
        mergedAt: pull.merged_at,
        subject: pull.title,
        body: pull.body ?? '',
        labels: (pull.labels ?? []).map((label) => label.name),
      })
    }
    if (pulls.length < 100) break
  }
  return entries
}

function writeFeed(source, entries) {
  const outputDir = path.join(root, 'src/generated')
  mkdirSync(outputDir, { recursive: true })
  const feed = {
    generatedAt: new Date().toISOString(),
    source,
    entries,
  }
  writeFileSync(path.join(outputDir, 'whatsNew.json'), `${JSON.stringify(feed, null, 2)}\n`)
  console.log(`Wrote ${entries.length} What's new entries from ${source}`)
}

async function main() {
  const overrides = readJson('src/content/whats-new-overrides.json', {})
  const seed = readJson('src/content/whats-new-seed.json', { entries: [] })

  try {
    const gitEntries = readGitEntries()
    if (gitEntries) {
      writeFeed('git', buildEntries(gitEntries, overrides))
      return
    }
  } catch (error) {
    console.warn(`Git history unavailable: ${error instanceof Error ? error.message : error}`)
  }

  try {
    const githubEntries = await readGitHubEntries()
    if (githubEntries.length > 0) {
      writeFeed('github', buildEntries(githubEntries, overrides))
      return
    }
  } catch (error) {
    console.warn(`GitHub history unavailable: ${error instanceof Error ? error.message : error}`)
  }

  const seedEntries = (seed.entries ?? []).map((entry) => ({
    pr: entry.pr,
    mergedAt: entry.mergedAt,
    subject: entry.title,
    body: entry.description,
    title: entry.title,
    description: entry.description,
    area: entry.area,
  }))
  writeFeed('seed', buildEntries(seedEntries, overrides))
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (invokedDirectly) {
  main().catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
}

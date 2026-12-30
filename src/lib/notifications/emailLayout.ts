import {
  EMAIL_TEMPLATE_DEFAULTS,
  VISIBLE_MERGE_KEYS,
  headingForKind,
  isPracticeFacingKind,
  subjectForKind,
  templateKeyForKind,
  type EmailKind,
  type VisibleMergeKey,
} from './templates.ts'
import { safeBrandColour, safeHttpsUrl } from './practiceEmailBranding.ts'

const BRAND_NAVY = '#23176F'
const BRAND_ORANGE = '#FF8247'

export const DEFAULT_ALLIDESK_EMAIL_LOGO_URL = 'https://allidesk.co.za/email/allidesk-logo.png'
export const ALLIDESK_EMAIL_LOGO_WIDTH = 160
export const ALLIDESK_EMAIL_LOGO_HEIGHT = 41

export type PracticeEmailHeader = {
  headerName?: string | null
  logoUrl?: string | null
  primaryColour?: string | null
}

function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function cleanLine(value: string) {
  return value.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 500)
}

function readOptionalEnv(name: string) {
  const runtime = globalThis as {
    Deno?: { env?: { get?: (key: string) => string | undefined } }
    process?: { env?: Record<string, string | undefined> }
  }
  const fromDeno = runtime.Deno?.env?.get?.(name)
  if (typeof fromDeno === 'string' && fromDeno.trim()) return fromDeno.trim()
  const fromNode = runtime.process?.env?.[name]
  if (typeof fromNode === 'string' && fromNode.trim()) return fromNode.trim()
  return ''
}

export function allideskEmailLogoUrl() {
  return safeHttpsUrl(readOptionalEnv('ALLIDESK_EMAIL_LOGO_URL')) || DEFAULT_ALLIDESK_EMAIL_LOGO_URL
}

function headerTextColour(background: string) {
  const hex = background.replace('#', '')
  const full = hex.length === 3 ? hex.split('').map((part) => part + part).join('') : hex
  const red = Number.parseInt(full.slice(0, 2), 16)
  const green = Number.parseInt(full.slice(2, 4), 16)
  const blue = Number.parseInt(full.slice(4, 6), 16)
  const luminance = (0.2126 * red + 0.7152 * green + 0.0722 * blue) / 255
  return luminance > 0.62 ? BRAND_NAVY : '#ffffff'
}

function allideskLogoHeaderHtml() {
  const logoUrl = escapeHtml(allideskEmailLogoUrl())
  return `<td style="background:${BRAND_NAVY};padding:28px 32px;">
                <img src="${logoUrl}" alt="AlliDesk" width="${ALLIDESK_EMAIL_LOGO_WIDTH}" height="${ALLIDESK_EMAIL_LOGO_HEIGHT}" style="display:block;width:${ALLIDESK_EMAIL_LOGO_WIDTH}px;height:auto;max-width:${ALLIDESK_EMAIL_LOGO_WIDTH}px;border:0;outline:none;text-decoration:none;color:#ffffff;font-family:Arial,sans-serif;font-size:24px;font-weight:700;letter-spacing:0.04em;">
                <div style="height:4px;width:56px;background:${BRAND_ORANGE};margin-top:14px;"></div>
              </td>`
}

function practiceHeaderHtml(input: { headerName: string; logoUrl: string; primaryColour: string }) {
  const background = input.primaryColour || BRAND_NAVY
  const textColour = headerTextColour(background)
  const name = escapeHtml(input.headerName)
  const identity = input.logoUrl
    ? `<img src="${escapeHtml(input.logoUrl)}" alt="${name}" width="160" style="display:block;width:160px;height:auto;max-width:160px;border:0;outline:none;text-decoration:none;color:${textColour};font-family:Arial,sans-serif;font-size:24px;font-weight:700;">`
    : `<div style="font-family:Arial,sans-serif;font-size:24px;font-weight:700;letter-spacing:0.02em;color:${textColour};">${name}</div>`
  return `<td style="background:${background};padding:28px 32px;">
                ${identity}
              </td>`
}

function cleanMergeValue(key: string, value: string) {
  if (key === 'onboarding_url') {
    const cleaned = value.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 500)
    return /^https:\/\/[A-Za-z0-9.-]+(?::\d+)?\/(onboarding|staff-invite)\/[0-9a-f]{64}$/.test(cleaned) ? cleaned : ''
  }
  return cleanLine(value)
}

export function safeMergeFields(input: Record<string, string | null | undefined>) {
  const safe: Partial<Record<VisibleMergeKey, string>> = {}
  for (const key of VISIBLE_MERGE_KEYS) {
    const value = input[key]
    if (typeof value !== 'string') continue
    const cleaned = cleanMergeValue(key, value)
    if (cleaned) safe[key] = cleaned
  }
  return safe
}

export function applyMerge(template: string, merge: Partial<Record<VisibleMergeKey, string>>) {
  const withValues = template.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (_match, key: string) => {
    if (!VISIBLE_MERGE_KEYS.includes(key as VisibleMergeKey)) return ''
    return merge[key as VisibleMergeKey] ?? ''
  })

  return withValues
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export function renderPlainText(body: string) {
  return body.replace(/\n{3,}/g, '\n\n').trim()
}

export function renderHtmlBody(body: string) {
  const escaped = escapeHtml(body)
  return escaped
    .split(/\n{2,}/)
    .map((paragraph) => `<p style="margin:0 0 16px;font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:${BRAND_NAVY};overflow-wrap:anywhere;word-break:break-word;">${paragraph.replaceAll('\n', '<br>')}</p>`)
    .join('')
}

function bodyWithoutStandaloneUrl(body: string, url: string) {
  if (!url) return body
  return body
    .split('\n')
    .filter((line) => line.trim() !== url)
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function actionButtonHtml(url: string, label: string) {
  return `<p style="margin:24px 0 8px;"><a href="${escapeHtml(url)}" style="display:inline-block;background:${BRAND_ORANGE};color:#ffffff;text-decoration:none;font-family:Arial,sans-serif;font-size:15px;font-weight:700;padding:12px 18px;border-radius:6px;">${escapeHtml(label)}</a></p>
                <p style="margin:0 0 16px;font-family:Arial,sans-serif;font-size:13px;line-height:1.5;color:#5c5678;overflow-wrap:anywhere;word-break:break-word;">or copy this link<br><a href="${escapeHtml(url)}" style="color:#5c5678;text-decoration:underline;">${escapeHtml(url)}</a></p>`
}

function practiceActionLabel(kind: EmailKind) {
  return kind === 'practice_staff_invite' ? 'Accept invite' : 'Finish setting up'
}

export function renderBrandedEmail(input: {
  kind: EmailKind
  practiceName: string
  merge: Record<string, string | null | undefined>
  templateBody?: string | null
  templateSubject?: string | null
  branding?: PracticeEmailHeader | null
}) {
  const templateKey = templateKeyForKind(input.kind)
  const defaults = EMAIL_TEMPLATE_DEFAULTS[templateKey]
  const merge = safeMergeFields({
    ...input.merge,
    practice_name: input.merge.practice_name || input.practiceName,
  })
  const bodyTemplate = input.templateBody?.trim() || defaults.body
  const textBody = renderPlainText(applyMerge(bodyTemplate, merge))
  const subject = applyMerge(subjectForKind(input.kind, input.templateSubject || defaults.subject), merge)
  const heading = headingForKind(input.kind)
  const practiceName = merge.practice_name || cleanLine(input.practiceName) || 'Your practice'
  const headerName = cleanLine(input.branding?.headerName ?? '') || practiceName
  const practiceLogoUrl = safeHttpsUrl(input.branding?.logoUrl ?? '')
  const practiceColour = safeBrandColour(input.branding?.primaryColour)
  const practiceFacing = isPracticeFacingKind(input.kind)
  const onboardingUrl = practiceFacing ? (merge.onboarding_url ?? '') : ''
  const htmlBody = practiceFacing ? bodyWithoutStandaloneUrl(textBody, onboardingUrl) : textBody
  const link = input.kind === 'patient_link_verification' ? '' : (merge.patient_link_url ?? '')
  const code = input.kind === 'patient_link_verification' ? (merge.verification_code ?? '') : ''
  const codeHtml = code
    ? `<p style="margin:8px 0 20px;font-family:Arial,sans-serif;font-size:32px;letter-spacing:0.18em;font-weight:700;color:${BRAND_NAVY};">${escapeHtml(code)}</p>`
    : ''
  const linkHtml = link
    ? `<p style="margin:24px 0 0;"><a href="${escapeHtml(link)}" style="display:inline-block;background:${BRAND_ORANGE};color:#ffffff;text-decoration:none;font-family:Arial,sans-serif;font-size:15px;font-weight:700;padding:12px 18px;border-radius:6px;">Open Patient Link</a></p>`
    : ''
  const actionHtml = onboardingUrl ? actionButtonHtml(onboardingUrl, practiceActionLabel(input.kind)) : ''

  const headerRow = practiceFacing
    ? `<tr>
              ${allideskLogoHeaderHtml()}
            </tr>`
    : `<tr>
              ${practiceHeaderHtml({ headerName, logoUrl: practiceLogoUrl, primaryColour: practiceColour })}
            </tr>`
  const footerHtml = practiceFacing
    ? 'This message was sent by AlliDesk.'
    : `Powered by AlliDesk<br>Reply to this email to reach the practice.`
  const textLead = practiceFacing ? 'AlliDesk' : headerName
  const footerText = practiceFacing
    ? 'This message was sent by AlliDesk.'
    : `Reply to this email to reach the practice.\nPowered by AlliDesk`

  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:0;background:#f4f2fb;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f2fb;padding:24px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#ffffff;border-radius:12px;overflow:hidden;">
            ${headerRow}
            <tr>
              <td style="padding:32px;">
                <h1 style="margin:0 0 20px;font-family:Arial,sans-serif;font-size:22px;line-height:1.3;color:${BRAND_NAVY};">${escapeHtml(heading)}</h1>
                ${codeHtml}
                ${renderHtmlBody(htmlBody)}
                ${actionHtml}
                ${linkHtml}
              </td>
            </tr>
            <tr>
              <td style="padding:8px 32px 28px;font-family:Arial,sans-serif;font-size:12px;line-height:1.5;color:#5c5678;">
                ${footerHtml}
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`

  const text = [
    textLead,
    heading,
    '',
    textBody,
    '',
    footerText,
  ].join('\n')

  return {
    subject,
    html,
    text,
    merge,
    templateKey,
  }
}

export function sanitizeDisplayName(value: string | null | undefined) {
  const cleaned = cleanLine(value ?? '').replace(/[<>"]/g, '')
  return cleaned || 'AlliDesk'
}

export function fromHeader(practiceName: string | null | undefined) {
  return `${sanitizeDisplayName(practiceName)} <notifications@allidesk.co.za>`
}

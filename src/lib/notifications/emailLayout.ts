import {
  EMAIL_TEMPLATE_DEFAULTS,
  VISIBLE_MERGE_KEYS,
  displayPersonName,
  headingForKind,
  isPracticeFacingKind,
  subjectForKind,
  templateKeyForKind,
  type EmailKind,
  type VisibleMergeKey,
} from './templates.ts'
import { markdownToEditorHtml } from '../noteMarkup.ts'
import { PRACTICE_EMAIL_LOGO_CID, safeBrandColour, safeEmailImageSrc, safeHttpsUrl } from './practiceEmailBranding.ts'

const BRAND_NAVY = '#23176F'
const BRAND_ORANGE = '#FF8247'
const BODY_TEXT = '#1f2937'
const MUTED_TEXT = '#4b5563'
const ALLIDESK_SITE = 'https://allidesk.co.za'
const NEUTRAL_OUTER = '#f3f4f6'

export const DEFAULT_ALLIDESK_EMAIL_LOGO_URL = 'https://allidesk.co.za/email/allidesk-logo.png'
export const ALLIDESK_EMAIL_LOGO_WIDTH = 160
export const ALLIDESK_EMAIL_LOGO_HEIGHT = 41

export type PracticeEmailHeader = {
  headerName?: string | null
  logoUrl?: string | null
  primaryColour?: string | null
  secondaryColour?: string | null
  logoWidth?: number | null
  logoHeight?: number | null
}

type Rgb = { red: number; green: number; blue: number }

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

function parseHexColour(value: string): Rgb | null {
  const hex = value.replace('#', '')
  const full = hex.length === 3 ? hex.split('').map((part) => part + part).join('') : hex
  if (!/^[0-9a-f]{6}$/i.test(full)) return null
  return {
    red: Number.parseInt(full.slice(0, 2), 16),
    green: Number.parseInt(full.slice(2, 4), 16),
    blue: Number.parseInt(full.slice(4, 6), 16),
  }
}

function channelLuminance(channel: number) {
  const value = channel / 255
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
}

function relativeLuminance(colour: Rgb) {
  return (0.2126 * channelLuminance(colour.red)) + (0.7152 * channelLuminance(colour.green)) + (0.0722 * channelLuminance(colour.blue))
}

function contrastRatio(first: Rgb, second: Rgb) {
  const lighter = Math.max(relativeLuminance(first), relativeLuminance(second))
  const darker = Math.min(relativeLuminance(first), relativeLuminance(second))
  return (lighter + 0.05) / (darker + 0.05)
}

function toHex({ red, green, blue }: Rgb) {
  return `#${[red, green, blue].map((channel) => Math.max(0, Math.min(255, Math.round(channel))).toString(16).padStart(2, '0')).join('')}`
}

function mixColours(colour: Rgb, other: Rgb, otherRatio: number): Rgb {
  return {
    red: colour.red + ((other.red - colour.red) * otherRatio),
    green: colour.green + ((other.green - colour.green) * otherRatio),
    blue: colour.blue + ((other.blue - colour.blue) * otherRatio),
  }
}

const WHITE: Rgb = { red: 255, green: 255, blue: 255 }
const DARK_TEXT: Rgb = { red: 31, green: 41, blue: 55 }

export function contrastingTextColour(background: string) {
  const colour = parseHexColour(background) ?? parseHexColour(BRAND_NAVY)!
  return contrastRatio(colour, WHITE) >= contrastRatio(colour, DARK_TEXT) ? '#ffffff' : BODY_TEXT
}

export function readableBrandAccent(primary: string) {
  const colour = parseHexColour(primary)
  if (!colour) return BRAND_NAVY
  if (contrastRatio(colour, WHITE) >= 4.5) return toHex(colour)
  let mixed = colour
  for (let step = 0; step < 8; step += 1) {
    mixed = mixColours(mixed, DARK_TEXT, 0.28)
    if (contrastRatio(mixed, WHITE) >= 4.5) return toHex(mixed)
  }
  return BODY_TEXT
}

export function outerBackgroundColour(primary: string, secondary: string) {
  const secondaryRgb = parseHexColour(secondary)
  if (secondaryRgb && relativeLuminance(secondaryRgb) >= 0.82) return toHex(secondaryRgb)
  const primaryRgb = parseHexColour(primary)
  if (!primaryRgb) return NEUTRAL_OUTER
  const tinted = mixColours(primaryRgb, WHITE, 0.92)
  return relativeLuminance(tinted) >= 0.86 ? toHex(tinted) : NEUTRAL_OUTER
}

function headerTextColour(background: string) {
  return contrastingTextColour(background)
}

function allideskLogoHeaderHtml() {
  const logoUrl = escapeHtml(allideskEmailLogoUrl())
  return `<td style="background:${BRAND_NAVY};padding:28px 32px;">
                <img src="${logoUrl}" alt="AlliDesk" width="${ALLIDESK_EMAIL_LOGO_WIDTH}" height="${ALLIDESK_EMAIL_LOGO_HEIGHT}" style="display:block;width:${ALLIDESK_EMAIL_LOGO_WIDTH}px;height:auto;max-width:${ALLIDESK_EMAIL_LOGO_WIDTH}px;border:0;outline:none;text-decoration:none;color:#ffffff;font-family:Arial,sans-serif;font-size:24px;font-weight:700;letter-spacing:0.04em;">
                <div style="height:4px;width:56px;background:${BRAND_ORANGE};margin-top:14px;"></div>
              </td>`
}

function practiceHeaderHtml(input: { headerName: string; logoUrl: string; primaryColour: string; logoWidth: number; logoHeight: number }) {
  const background = input.primaryColour || BRAND_NAVY
  const textColour = headerTextColour(background)
  const name = escapeHtml(input.headerName)
  const logo = input.logoUrl
    ? `<img src="${escapeHtml(input.logoUrl)}" alt="${name}" width="${input.logoWidth}" height="${input.logoHeight}" style="display:block;width:${input.logoWidth}px;height:${input.logoHeight}px;max-width:${input.logoWidth}px;border:0;outline:none;text-decoration:none;color:${textColour};font-family:Arial,sans-serif;font-size:24px;font-weight:700;">
                <div style="margin-top:12px;font-family:Arial,sans-serif;font-size:16px;font-weight:700;letter-spacing:0.02em;color:${textColour};">${name}</div>`
    : `<div style="font-family:Arial,sans-serif;font-size:24px;font-weight:700;letter-spacing:0.02em;color:${textColour};">${name}</div>`
  return `<td style="background:${background};padding:28px 32px;">
                ${logo}
              </td>`
}

function isPatientLinkUrl(value: string) {
  return /^https:\/\/allidesk\.co\.za\/p\/[A-Za-z0-9_-]{6,128}$/.test(value)
}

function cleanMergeValue(key: string, value: string) {
  if (key === 'onboarding_url') {
    const cleaned = value.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 500)
    return /^https:\/\/[A-Za-z0-9.-]+(?::\d+)?\/(onboarding|staff-invite)\/[0-9a-f]{64}$/.test(cleaned) ? cleaned : ''
  }
  if (key === 'login_url') {
    const cleaned = value.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 500)
    return /^https:\/\/allidesk\.co\.za\/?$/.test(cleaned) ? 'https://allidesk.co.za/' : ''
  }
  if (key === 'patient_link_url' || key === 'patient_onboarding_url') {
    const cleaned = value.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 500)
    return isPatientLinkUrl(cleaned) ? cleaned : ''
  }
  if (key === 'patient_preferred_name' || key === 'contact_name') {
    return displayPersonName(cleanLine(value)).slice(0, 500)
  }
  if (key === 'custom_subject') {
    return cleanLine(value).slice(0, 200)
  }
  if (key === 'custom_body') {
    return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, 8000)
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

const DANGLING_LINK_PROMPTS = [
  /^you can view the appointment here:?$/i,
  /^open your patient link to view it:?$/i,
  /^complete your details before your visit:?$/i,
  /^please complete your intake and onboarding details before the appointment\.?$/i,
]

export function stripPatientLinkCopy(body: string, urls: string[]) {
  const urlSet = new Set(urls.filter(Boolean))
  const lines = body.split('\n')
  const kept: string[] = []
  for (let index = 0; index < lines.length; index += 1) {
    const trimmed = lines[index].trim()
    if (urlSet.has(trimmed)) continue
    const next = lines[index + 1]?.trim() ?? ''
    if (DANGLING_LINK_PROMPTS.some((pattern) => pattern.test(trimmed)) && (!next || urlSet.has(next) || DANGLING_LINK_PROMPTS.some((pattern) => pattern.test(next)))) {
      continue
    }
    if (DANGLING_LINK_PROMPTS.some((pattern) => pattern.test(trimmed)) && !urls.some(Boolean)) {
      continue
    }
    kept.push(lines[index])
  }
  return kept.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

export function renderHtmlBody(body: string, textColour = BODY_TEXT) {
  const escaped = escapeHtml(body)
  return escaped
    .split(/\n{2,}/)
    .map((paragraph) => `<p style="margin:0 0 16px;font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:${textColour};overflow-wrap:anywhere;word-break:break-word;">${paragraph.replaceAll('\n', '<br>')}</p>`)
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

function actionButtonHtml(url: string, label: string, background: string, textColour: string, mutedColour: string) {
  return `<p style="margin:24px 0 8px;"><a href="${escapeHtml(url)}" style="display:inline-block;background:${background};color:${textColour};text-decoration:none;font-family:Arial,sans-serif;font-size:15px;font-weight:700;padding:12px 18px;border-radius:6px;">${escapeHtml(label)}</a></p>
                <p style="margin:0 0 16px;font-family:Arial,sans-serif;font-size:13px;line-height:1.5;color:${mutedColour};overflow-wrap:anywhere;word-break:break-word;">or copy this link<br><a href="${escapeHtml(url)}" style="color:${mutedColour};text-decoration:underline;">${escapeHtml(url)}</a></p>`
}

function practiceActionLabel(kind: EmailKind) {
  if (kind === 'practice_login_ready') return 'Log in to AlliDesk'
  return kind === 'practice_staff_invite' ? 'Accept invite' : 'Finish setting up'
}

function patientActionLabel(kind: EmailKind) {
  if (kind === 'invoice_available' || kind === 'statement_available' || kind === 'payment_due' || kind === 'patient_link_resent') return 'Open Patient Link'
  return 'View appointment'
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
  const mergedBody = renderPlainText(applyMerge(bodyTemplate, merge))
  const subject = applyMerge(subjectForKind(input.kind, input.templateSubject || defaults.subject), merge)
  const heading = input.kind === 'feedback_communication'
    ? (merge.custom_subject || subject)
    : headingForKind(input.kind)
  const practiceName = merge.practice_name || cleanLine(input.practiceName) || 'Your practice'
  const headerName = cleanLine(input.branding?.headerName ?? '') || practiceName
  const practiceLogoUrl = safeEmailImageSrc(input.branding?.logoUrl ?? '')
  const practiceColour = safeBrandColour(input.branding?.primaryColour)
  const secondaryColour = safeBrandColour(input.branding?.secondaryColour)
  const practiceFacing = isPracticeFacingKind(input.kind)
  const onboardingUrl = practiceFacing ? (merge.onboarding_url ?? '') : ''
  const loginUrl = input.kind === 'practice_login_ready' ? (merge.login_url ?? '') : ''
  const practiceActionUrl = loginUrl || onboardingUrl
  const patientLink = !practiceFacing && input.kind !== 'patient_link_verification' && input.kind !== 'feedback_communication' ? (merge.patient_link_url ?? '') : ''
  const patientOnboardingUrl = !practiceFacing && (input.kind === 'booking_confirmed' || input.kind === 'booking_rescheduled' || input.kind === 'appointment_reminder')
    ? (merge.patient_onboarding_url ?? '')
    : ''
  const htmlBody = practiceFacing
    ? bodyWithoutStandaloneUrl(mergedBody, practiceActionUrl)
    : stripPatientLinkCopy(mergedBody, [patientLink, patientOnboardingUrl])
  const textBody = practiceFacing
    ? mergedBody
    : htmlBody
  const code = input.kind === 'patient_link_verification' ? (merge.verification_code ?? '') : ''

  const headerBackground = practiceFacing ? BRAND_NAVY : (practiceColour || BRAND_NAVY)
  const accent = practiceFacing ? BRAND_ORANGE : readableBrandAccent(practiceColour || BRAND_NAVY)
  const buttonText = practiceFacing ? '#ffffff' : contrastingTextColour(accent)
  const headingColour = practiceFacing ? BRAND_NAVY : readableBrandAccent(practiceColour || BRAND_NAVY)
  const bodyColour = practiceFacing ? BRAND_NAVY : BODY_TEXT
  const mutedColour = practiceFacing ? '#5c5678' : MUTED_TEXT
  const outerBackground = practiceFacing ? '#f4f2fb' : outerBackgroundColour(practiceColour, secondaryColour)
  const logoWidth = Math.max(1, Math.round(input.branding?.logoWidth || 160))
  const logoHeight = Math.max(1, Math.round(input.branding?.logoHeight || 48))

  const codeHtml = code
    ? `<p style="margin:8px 0 20px;font-family:Arial,sans-serif;font-size:32px;letter-spacing:0.18em;font-weight:700;color:${headingColour};">${escapeHtml(code)}</p>`
    : ''
  const onboardingHtml = patientOnboardingUrl
    ? actionButtonHtml(patientOnboardingUrl, 'Complete your details before your visit', accent, buttonText, mutedColour)
    : ''
  const linkHtml = patientLink
    ? actionButtonHtml(patientLink, patientActionLabel(input.kind), accent, buttonText, mutedColour)
    : ''
  const actionHtml = practiceActionUrl ? actionButtonHtml(practiceActionUrl, practiceActionLabel(input.kind), BRAND_ORANGE, '#ffffff', '#5c5678') : ''

  const headerRow = practiceFacing
    ? `<tr>
              ${allideskLogoHeaderHtml()}
            </tr>`
    : `<tr>
              ${practiceHeaderHtml({ headerName, logoUrl: practiceLogoUrl, primaryColour: headerBackground, logoWidth, logoHeight })}
            </tr>`
  const footerHtml = practiceFacing
    ? 'This message was sent by AlliDesk.'
    : `<a href="${ALLIDESK_SITE}" style="color:${mutedColour};text-decoration:underline;">Powered by AlliDesk</a><br>Reply to this email to reach the practice.`
  const textLead = practiceFacing ? 'AlliDesk' : headerName
  const footerText = practiceFacing
    ? 'This message was sent by AlliDesk.'
    : `Reply to this email to reach the practice.\nPowered by AlliDesk`

  const textParts = [textLead, heading, '', textBody]
  if (patientOnboardingUrl) {
    textParts.push('', 'Complete your details before your visit:', patientOnboardingUrl)
  }
  if (patientLink) {
    textParts.push('', `${patientActionLabel(input.kind)}:`, patientLink)
  }
  textParts.push('', footerText)

  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:0;background:${outerBackground};">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:${outerBackground};padding:24px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#ffffff;border-radius:12px;overflow:hidden;">
            ${headerRow}
            <tr>
              <td style="padding:32px;">
                <h1 style="margin:0 0 20px;font-family:Arial,sans-serif;font-size:22px;line-height:1.3;color:${headingColour};">${escapeHtml(heading)}</h1>
                ${codeHtml}
                ${input.kind === 'feedback_communication' ? `<div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:${bodyColour};">${markdownToEditorHtml(htmlBody)}</div>` : renderHtmlBody(htmlBody, bodyColour)}
                ${onboardingHtml}
                ${actionHtml}
                ${linkHtml}
              </td>
            </tr>
            <tr>
              <td style="padding:8px 32px 28px;font-family:Arial,sans-serif;font-size:12px;line-height:1.5;color:${mutedColour};">
                ${footerHtml}
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`

  return {
    subject,
    html,
    text: textParts.join('\n'),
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

export { PRACTICE_EMAIL_LOGO_CID }

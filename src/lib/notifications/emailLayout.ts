import {
  EMAIL_TEMPLATE_DEFAULTS,
  VISIBLE_MERGE_KEYS,
  headingForKind,
  subjectForKind,
  templateKeyForKind,
  type EmailKind,
  type VisibleMergeKey,
} from './templates.ts'

const BRAND_NAVY = '#23176F'
const BRAND_ORANGE = '#FF8247'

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
    .map((paragraph) => `<p style="margin:0 0 16px;font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:${BRAND_NAVY};">${paragraph.replaceAll('\n', '<br>')}</p>`)
    .join('')
}

export function renderBrandedEmail(input: {
  kind: EmailKind
  practiceName: string
  merge: Record<string, string | null | undefined>
  templateBody?: string | null
  templateSubject?: string | null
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
  const link = input.kind === 'patient_link_verification' ? '' : (merge.patient_link_url ?? '')
  const code = input.kind === 'patient_link_verification' ? (merge.verification_code ?? '') : ''
  const codeHtml = code
    ? `<p style="margin:8px 0 20px;font-family:Arial,sans-serif;font-size:32px;letter-spacing:0.18em;font-weight:700;color:${BRAND_NAVY};">${escapeHtml(code)}</p>`
    : ''
  const linkHtml = link
    ? `<p style="margin:24px 0 0;"><a href="${escapeHtml(link)}" style="display:inline-block;background:${BRAND_ORANGE};color:#ffffff;text-decoration:none;font-family:Arial,sans-serif;font-size:15px;font-weight:700;padding:12px 18px;border-radius:6px;">Open Patient Link</a></p>`
    : ''

  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:0;background:#f4f2fb;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f2fb;padding:24px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#ffffff;border-radius:12px;overflow:hidden;">
            <tr>
              <td style="background:${BRAND_NAVY};padding:28px 32px;">
                <div style="font-family:Arial,sans-serif;font-size:24px;font-weight:700;letter-spacing:0.04em;color:#ffffff;">AlliDesk</div>
                <div style="height:4px;width:56px;background:${BRAND_ORANGE};margin-top:14px;"></div>
              </td>
            </tr>
            <tr>
              <td style="padding:32px;">
                <h1 style="margin:0 0 20px;font-family:Arial,sans-serif;font-size:22px;line-height:1.3;color:${BRAND_NAVY};">${escapeHtml(heading)}</h1>
                ${codeHtml}
                ${renderHtmlBody(textBody)}
                ${linkHtml}
              </td>
            </tr>
            <tr>
              <td style="padding:8px 32px 28px;font-family:Arial,sans-serif;font-size:12px;line-height:1.5;color:#5c5678;">
                Sent for ${escapeHtml(practiceName)} via AlliDesk. Reply to this email to reach the practice.
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`

  const text = [
    'AlliDesk',
    heading,
    '',
    textBody,
    '',
    `Sent for ${practiceName} via AlliDesk. Reply to this email to reach the practice.`,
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

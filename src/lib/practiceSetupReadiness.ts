export type PracticeSetupReadinessInput = {
  onboardingStatus?: string | null
  detailsCompletedAt?: string | null
  bankingSavedAt?: string | null
  vatSavedAt?: string | null
  pricesReadyAt?: string | null
  setupCompletedAt?: string | null
  profileStatus?: string | null
  mainEmail?: string | null
  hasPracticeEmailFlag?: boolean | null
  hasPriceListFlag?: boolean | null
  hasPriceListItems?: boolean | null
  hasBillingSettingsFlag?: boolean | null
  hasMainLocationFlag?: boolean | null
  mainLocationHasAddress?: boolean | null
  hasDefaultBankAccount?: boolean | null
  vatConfiguredAt?: string | null
}

export type PracticeSetupReadiness = {
  practiceEmail: boolean
  priceList: boolean
  billing: boolean
  mainLocation: boolean
}

function hasText(value: string | null | undefined) {
  return Boolean(value && value.trim())
}

function onboardingStillOpen(input: PracticeSetupReadinessInput) {
  if (input.setupCompletedAt) return false
  if (input.onboardingStatus === 'setup_done') return false
  if (input.onboardingStatus === 'invited' || input.onboardingStatus === 'details_done') return true
  if (input.detailsCompletedAt) return true
  return input.profileStatus === 'draft'
}

function detailsConfirmed(input: PracticeSetupReadinessInput) {
  if (hasText(input.detailsCompletedAt)) return true
  if (input.onboardingStatus === 'details_done' || input.onboardingStatus === 'setup_done') {
    return input.profileStatus !== 'draft'
  }
  return input.profileStatus === 'active'
}

export function resolvePracticeSetupReadiness(input: PracticeSetupReadinessInput): PracticeSetupReadiness {
  const emailPresent = hasText(input.mainEmail) || input.hasPracticeEmailFlag === true
  const practiceEmail = emailPresent && detailsConfirmed(input)

  const priceList = input.hasPriceListItems === true
    || hasText(input.pricesReadyAt)
    || (input.hasPriceListItems == null && !hasText(input.pricesReadyAt) && !onboardingStillOpen(input) && input.hasPriceListFlag === true)

  const bankSaved = input.hasDefaultBankAccount === true || hasText(input.bankingSavedAt)
  const vatSaved = hasText(input.vatConfiguredAt) || hasText(input.vatSavedAt)
  const billing = bankSaved && (
    vatSaved
    || (input.vatConfiguredAt == null && input.vatSavedAt == null && Boolean(input.setupCompletedAt))
    || (input.vatConfiguredAt == null && input.vatSavedAt == null && input.onboardingStatus === 'setup_done' && !onboardingStillOpen(input))
  )

  const mainLocation = input.mainLocationHasAddress === true
    || (
      input.mainLocationHasAddress == null
      && detailsConfirmed(input)
      && input.hasMainLocationFlag !== false
    )

  return { practiceEmail, priceList, billing, mainLocation }
}

export function practiceSetupReadyCount(readiness: PracticeSetupReadiness) {
  return [readiness.practiceEmail, readiness.priceList, readiness.billing, readiness.mainLocation].filter(Boolean).length
}

export function practiceOnboardingSupportMessage(input: {
  onboardingStatus?: string | null
  invitedAt?: string | null
  detailsCompletedAt?: string | null
  setupCompletedAt?: string | null
  formatWhen: (value: string | null | undefined) => string
}) {
  if (input.setupCompletedAt || input.onboardingStatus === 'setup_done' || !input.onboardingStatus) {
    return null
  }
  if (input.onboardingStatus === 'invited' || !input.detailsCompletedAt) {
    const invitedOn = input.invitedAt ? ` Invited ${input.formatWhen(input.invitedAt)}.` : ''
    return `Invite sent, onboarding not started.${invitedOn}`
  }
  if (input.onboardingStatus === 'details_done') {
    return 'Practice details saved. Setup is not finished yet.'
  }
  return null
}

import assert from 'node:assert/strict'
import test from 'node:test'
import {
  practiceOnboardingSupportMessage,
  practiceSetupReadyCount,
  resolvePracticeSetupReadiness,
} from './practiceSetupReadiness.ts'

test('a newly created practice is not ready just because seed rows exist', () => {
  const readiness = resolvePracticeSetupReadiness({
    onboardingStatus: 'invited',
    detailsCompletedAt: null,
    setupCompletedAt: null,
    profileStatus: 'draft',
    mainEmail: 'admin@example-family-therapy.test',
    hasPracticeEmailFlag: true,
    hasPriceListFlag: false,
    hasBillingSettingsFlag: true,
    hasMainLocationFlag: true,
    hasDefaultBankAccount: false,
    vatConfiguredAt: null,
  })

  assert.deepEqual(readiness, {
    practiceEmail: false,
    priceList: false,
    billing: false,
    mainLocation: false,
  })
  assert.equal(practiceSetupReadyCount(readiness), 0)
})

test('confirmed details make email and location ready, but not billing or prices', () => {
  const readiness = resolvePracticeSetupReadiness({
    onboardingStatus: 'details_done',
    detailsCompletedAt: '2027-01-02T08:00:00.000Z',
    setupCompletedAt: null,
    profileStatus: 'active',
    mainEmail: 'hello@harbour-kids.example',
    hasPracticeEmailFlag: true,
    hasPriceListFlag: false,
    hasBillingSettingsFlag: true,
    hasMainLocationFlag: true,
    hasDefaultBankAccount: false,
    vatConfiguredAt: null,
  })

  assert.deepEqual(readiness, {
    practiceEmail: true,
    priceList: false,
    billing: false,
    mainLocation: true,
  })
})

test('billing is ready only after a bank account and VAT are saved', () => {
  const bankingOnly = resolvePracticeSetupReadiness({
    onboardingStatus: 'details_done',
    detailsCompletedAt: '2027-01-02T08:00:00.000Z',
    bankingSavedAt: '2027-01-02T09:00:00.000Z',
    profileStatus: 'active',
    mainEmail: 'hello@harbour-kids.example',
    hasDefaultBankAccount: true,
    vatConfiguredAt: null,
    hasMainLocationFlag: true,
  })
  assert.equal(bankingOnly.billing, false)

  const bankingAndVat = resolvePracticeSetupReadiness({
    onboardingStatus: 'details_done',
    detailsCompletedAt: '2027-01-02T08:00:00.000Z',
    bankingSavedAt: '2027-01-02T09:00:00.000Z',
    vatSavedAt: '2027-01-02T09:10:00.000Z',
    profileStatus: 'active',
    mainEmail: 'hello@harbour-kids.example',
    hasDefaultBankAccount: true,
    vatConfiguredAt: '2027-01-02T09:10:00.000Z',
    hasMainLocationFlag: true,
  })
  assert.equal(bankingAndVat.billing, true)
})

test('a price list is ready only when items exist', () => {
  const emptyList = resolvePracticeSetupReadiness({
    onboardingStatus: 'details_done',
    detailsCompletedAt: '2027-01-02T08:00:00.000Z',
    profileStatus: 'active',
    mainEmail: 'hello@harbour-kids.example',
    hasPriceListFlag: true,
    hasPriceListItems: false,
    hasMainLocationFlag: true,
  })
  assert.equal(emptyList.priceList, false)

  const withItems = resolvePracticeSetupReadiness({
    onboardingStatus: 'details_done',
    detailsCompletedAt: '2027-01-02T08:00:00.000Z',
    pricesReadyAt: '2027-01-02T10:00:00.000Z',
    profileStatus: 'active',
    mainEmail: 'hello@harbour-kids.example',
    hasPriceListFlag: true,
    hasPriceListItems: true,
    hasMainLocationFlag: true,
  })
  assert.equal(withItems.priceList, true)
})

test('invite support message names the unstarted onboarding and invite date', () => {
  assert.equal(
    practiceOnboardingSupportMessage({
      onboardingStatus: 'invited',
      invitedAt: '2027-01-02T07:00:00.000Z',
      detailsCompletedAt: null,
      formatWhen: () => '2 Jan 2027, 09:00',
    }),
    'Invite sent, onboarding not started. Invited 2 Jan 2027, 09:00.',
  )
})

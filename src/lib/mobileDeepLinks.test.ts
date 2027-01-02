import assert from 'node:assert/strict'
import test from 'node:test'
import {
  isDesktopOnlyMobilePath,
  mobileAddBookingHref,
  mobilePatientHref,
  mobileSessionHref,
  mobileTabForPath,
  mobileWrapUpHref,
} from './mobileDeepLinks.ts'

test('mobile tabs follow the existing practice routes', () => {
  assert.equal(mobileTabForPath('/overview'), 'today')
  assert.equal(mobileTabForPath('/bookings'), 'calendar')
  assert.equal(mobileTabForPath('/calendar'), 'calendar')
  assert.equal(mobileTabForPath('/patients'), 'patients')
  assert.equal(mobileTabForPath('/more'), 'more')
})

test('booking and patient links open the matching mobile screens', () => {
  assert.equal(mobileSessionHref('book-ami'), '/bookings?booking=book-ami')
  assert.equal(mobilePatientHref('pat-ami'), '/patients?patient=pat-ami')
  assert.equal(mobileWrapUpHref('book-ami', 'ses-ami'), '/bookings?booking=book-ami&wrapup=1&session=ses-ami')
  assert.equal(mobileAddBookingHref('2027-01-02', '09:00'), '/bookings?new=1&date=2027-01-02&time=09%3A00')
})

test('practice setup and Super Admin stay off the mobile shell', () => {
  assert.equal(isDesktopOnlyMobilePath('/practice/profile'), true)
  assert.equal(isDesktopOnlyMobilePath('/finance/price-lists'), true)
  assert.equal(isDesktopOnlyMobilePath('/super-admin'), true)
  assert.equal(isDesktopOnlyMobilePath('/overview'), false)
  assert.equal(isDesktopOnlyMobilePath('/bookings'), false)
})

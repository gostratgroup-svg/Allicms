import { useMemo } from 'react'
import { PatientLinkPortal, type PatientLinkIntake, type PatientLinkPortalData, type PatientLinkPreviewState } from './PatientLinkPortal'

const practiceLogo = 'data:image/svg+xml;utf8,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="48" viewBox="0 0 160 48"><rect width="160" height="48" rx="8" fill="#78F0C0"/><text x="16" y="30" fill="#181818" font-family="Arial, sans-serif" font-size="16" font-weight="700">Spurgon Physio</text></svg>',
)

const practiceBranding = {
  logo_url: null,
  primary_colour: '#181818',
  secondary_colour: '#E8E8E8',
  accent_colour: '#78F0C0',
  patient_link_branding_enabled: true,
}

const fallbackBranding = {
  logo_url: null,
  primary_colour: null,
  secondary_colour: null,
  accent_colour: null,
  patient_link_branding_enabled: false,
}

const harbourPractice = {
  display_name: 'Spurgon Physiotherapy',
  email: 'hello@spurgonphysio.example',
  phone: '021 555 0148',
  website: 'spurgonphysio.example',
  location: {
    name: 'Gardens rooms',
    address_line_1: '18 Kloof Street',
    suburb: 'Gardens',
    city: 'Cape Town',
    postal_code: '8001',
    phone: '021 555 0148',
    email: 'hello@spurgonphysio.example',
  },
}

const landingPortal: PatientLinkPortalData = {
  access_state: 'active',
  session: { expires_at: '2027-01-02T12:00:00.000Z' },
  selected_patient: {
    public_identifier: 'preview-patient',
    display_name: 'Charl Spurgon',
    patient_number: 'SP-1042',
    patient_type: 'adult',
  },
  practice: harbourPractice,
  branding: practiceBranding,
  overview: {
    next_appointment: {
      id: 'apt-1',
      start_at: '2027-01-08T08:00:00.000Z',
      end_at: '2027-01-08T08:45:00.000Z',
      therapist_name: 'Lebo Mokoena',
      location_name: 'Gardens rooms',
      appointment_type: 'follow_up',
      status: 'confirmed',
      title: 'Follow-up session',
    },
    outstanding_balance: 450,
  },
  appointments: [
    {
      id: 'apt-1',
      start_at: '2027-01-08T08:00:00.000Z',
      end_at: '2027-01-08T08:45:00.000Z',
      therapist_name: 'Lebo Mokoena',
      location_name: 'Gardens rooms',
      appointment_type: 'follow_up',
      status: 'confirmed',
      title: 'Follow-up session',
    },
    {
      id: 'apt-2',
      start_at: '2026-12-11T09:00:00.000Z',
      end_at: '2026-12-11T09:45:00.000Z',
      therapist_name: 'Lebo Mokoena',
      location_name: 'Gardens rooms',
      appointment_type: 'follow_up',
      status: 'completed',
      title: 'Follow-up session',
    },
  ],
  invoices: [
    {
      invoice_number: '0003202',
      invoice_status: 'issued',
      payment_status: 'awaiting_payment',
      invoice_date: '2026-10-19',
      due_date: '2026-10-26',
      currency_code: 'ZAR',
      subtotal_amount: 395,
      tax_total: 0,
      total_amount: 395,
      amount_paid: 0,
      balance_due: 395,
      party: {
        responsible_party_name: 'Mrs Anna Example',
        patient_full_name: 'Ms Tom Example',
        billing_email: 'anna.example@example.test',
        billing_phone: '021 555 0101',
        billing_address: { display: '8 Sample Road, Gardens, Cape Town' },
        patient_number: 'SP-1042',
        patient_date_of_birth: '2022-06-23',
        patient_icd10_code: 'Z50.1',
        medical_aid_context: {
          has_medical_aid: true,
          scheme: 'Bankmed',
          plan: 'Plus',
          membership_number: '123456',
          main_member_name: 'Anna Example',
          main_member_id_number: '8001010000000',
        },
      },
      issuer: {
        practice_trading_name: 'Example OT Practice',
        practice_legal_name: 'Example OT Practice',
        practice_email: 'accounts@example.test',
        practice_phone: '021 555 0148',
        practice_website: 'example.test',
        practice_registration_number: null,
        practice_vat_number: null,
        practice_address: { display: '18 Kloof Street, Gardens, Cape Town, 8001, South Africa' },
        location_name: 'Gardens rooms',
        location_address: {},
        therapist_name: 'Jane Smith',
        therapist_profession: 'Occupational Therapist',
        therapist_practice_number: '0123456',
        practice_number: '0123456',
        bank_account_holder: 'Example OT Practice',
        bank_name: 'Example Bank',
        bank_account_number: '123456789',
        bank_branch_code: '250655',
        bank_account_type: 'cheque',
        invoice_footer: 'The practice does not claim directly from your medical aid and the parent or guardian is responsible for the account.',
        payment_instructions: null,
        payment_reference_instruction: 'Use your SURNAME as reference',
        branding: { primary_colour: '#221672' },
        snapshot: {},
      },
      lines: [{
        procedure_name: '30 min Parent Feedback',
        procedure_code: '66108',
        quantity: 1,
        unit_price: 395,
        tax_amount: 0,
        line_total: 395,
        icd10_code: 'Z50.1',
        currency_code: 'ZAR',
      }],
    },
  ],
  receipts: [
    {
      receipt_number: 'RCT-1008',
      receipt_status: 'issued',
      receipt_date: '2026-11-20',
      payment_amount: 450,
      currency_code: 'ZAR',
      payment_method: 'card',
      payment_reference: 'Card payment',
    },
  ],
}

const intakeForm: PatientLinkIntake = {
  ok: true,
  requires_intake: true,
  details_submitted: false,
  patient: {
    first_name: 'Charl',
    last_name: 'Spurgon',
    preferred_name: 'Charl',
    date_of_birth: '1988-04-12',
    email: 'charl.spurgon@example.test',
    phone: '021 555 0101',
    patient_type: 'adult',
  },
  address: {
    address_line_1: '12 Orange Street',
    suburb: 'Gardens',
    city: 'Cape Town',
    province: 'Western Cape',
    postal_code: '8001',
  },
  medical_aid: { has_medical_aid: true, medical_aid_name: 'Example Medical Aid', medical_aid_number: '123456' },
  guardian: { full_name: 'Alex Spurgon', relationship_to_patient: 'spouse', email: 'alex.spurgon@example.test', phone: '021 555 0102' },
}

const confirmIntake: PatientLinkIntake = {
  ...intakeForm,
  details_prefilled: true,
}

const completedIntake: PatientLinkIntake = {
  ...intakeForm,
  requires_intake: false,
  details_submitted: true,
  requires_forms: false,
  forms: [],
}

export function PatientLinkPreviewPage() {
  const params = new URLSearchParams(window.location.search)
  const state = params.get('state') ?? 'landing'
  const startStep = params.get('step') ?? undefined
  const fallback = params.get('branding') === 'fallback'

  const preview = useMemo<PatientLinkPreviewState>(() => {
    const branding = fallback ? fallbackBranding : practiceBranding
    const logoSrc = fallback ? '' : practiceLogo
    const portalData = { ...landingPortal, branding }
    if (state === 'expired') {
      return {
        context: {
          access_state: 'not_found',
          practice: harbourPractice,
          branding,
        },
        logoSrc,
      }
    }
    if (state === 'confirm' || state === 'form') {
      return {
        context: {
          access_state: 'active',
          practice: harbourPractice,
          branding,
        },
        portalData,
        intake: state === 'confirm' ? confirmIntake : intakeForm,
        sessionToken: 'preview-session',
        publicIdentifier: 'preview-patient',
        logoSrc,
        view: 'intake',
        startStep,
      }
    }
    if (state === 'appointments' || state === 'invoices' || state === 'receipts' || state === 'privacy') {
      return {
        context: {
          access_state: 'active',
          practice: harbourPractice,
          branding,
        },
        portalData,
        intake: completedIntake,
        sessionToken: 'preview-session',
        publicIdentifier: 'preview-patient',
        logoSrc,
        view: state,
      }
    }
    if (state === 'complete') {
      return {
        context: {
          access_state: 'active',
          practice: harbourPractice,
          branding,
        },
        portalData,
        intake: completedIntake,
        sessionToken: 'preview-session',
        publicIdentifier: 'preview-patient',
        logoSrc,
        view: 'complete',
      }
    }
    return {
      context: {
        access_state: 'active',
        practice: harbourPractice,
        branding,
      },
      portalData,
      intake: completedIntake,
      sessionToken: 'preview-session',
      publicIdentifier: 'preview-patient',
      logoSrc,
      view: 'overview',
    }
  }, [fallback, startStep, state])

  return <PatientLinkPortal preview={preview} />
}

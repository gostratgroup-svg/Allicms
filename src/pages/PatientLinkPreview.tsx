import { useMemo } from 'react'
import { PatientLinkPortal, type PatientLinkIntake, type PatientLinkPortalData, type PatientLinkPreviewState } from './PatientLinkPortal'

const harbourBranding = {
  logo_url: null,
  primary_colour: '#1f6f6a',
  accent_colour: '#e07a3d',
}

const harbourPractice = {
  display_name: 'Harbour Allied Health',
  email: 'hello@harbourallied.example',
  phone: '021 555 0148',
  website: 'harbourallied.example',
  location: {
    name: 'Gardens rooms',
    address_line_1: '18 Kloof Street',
    suburb: 'Gardens',
    city: 'Cape Town',
    postal_code: '8001',
    phone: '021 555 0148',
    email: 'hello@harbourallied.example',
  },
}

const landingPortal: PatientLinkPortalData = {
  access_state: 'active',
  session: { expires_at: '2027-01-02T12:00:00.000Z' },
  selected_patient: {
    public_identifier: 'preview-patient',
    display_name: 'Amina Cole',
    patient_number: 'HAH-0007',
    patient_type: 'child',
  },
  practice: harbourPractice,
  branding: harbourBranding,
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
}

const intakeForm: PatientLinkIntake = {
  ok: true,
  requires_intake: true,
  patient: {
    first_name: 'Amina',
    last_name: 'Cole',
    preferred_name: 'Ami',
    date_of_birth: '2016-04-12',
    email: 'jordan.cole@example.test',
    phone: '021 555 0101',
    patient_type: 'child',
  },
  address: {
    address_line_1: '12 Orange Street',
    suburb: 'Gardens',
    city: 'Cape Town',
    province: 'Western Cape',
    postal_code: '8001',
  },
  medical_aid: { has_medical_aid: true, medical_aid_name: 'Example Medical Aid', medical_aid_number: '123456' },
  guardian: { full_name: 'Jordan Cole', relationship_to_patient: 'parent', email: 'jordan.cole@example.test', phone: '021 555 0102' },
}

export function PatientLinkPreviewPage() {
  const params = new URLSearchParams(window.location.search)
  const state = params.get('state') ?? 'landing'

  const preview = useMemo<PatientLinkPreviewState>(() => {
    if (state === 'expired') {
      return {
        context: {
          access_state: 'not_found',
          practice: harbourPractice,
          branding: harbourBranding,
        },
      }
    }
    if (state === 'form') {
      return {
        context: {
          access_state: 'active',
          practice: harbourPractice,
          branding: harbourBranding,
        },
        portalData: landingPortal,
        intake: intakeForm,
        sessionToken: 'preview-session',
        publicIdentifier: 'preview-patient',
        view: 'intake',
      }
    }
    return {
      context: {
        access_state: 'active',
        practice: harbourPractice,
        branding: harbourBranding,
      },
      portalData: landingPortal,
      sessionToken: 'preview-session',
      publicIdentifier: 'preview-patient',
      view: 'overview',
    }
  }, [state])

  return <PatientLinkPortal preview={preview} />
}

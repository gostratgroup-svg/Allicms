export type HelpGuideMedia =
  | {
      kind: 'video'
      src: string
      poster: string
    }
  | {
      kind: 'screenshots'
      frames: Array<{ src: string; caption: string }>
    }

export type HelpGuide = {
  id: string
  topic: string
  title: string
  summary: string
  keywords: string[]
  steps: string[]
  media: HelpGuideMedia
}

export const helpTopics = [
  'Getting Started',
  'Bookings',
  'The Session Process',
  'Patients',
  'Notifications & Flags',
  'Finance & Invoices',
  'Practice Setup',
] as const

export const helpGuides: HelpGuide[] = [
  {
    id: 'getting-started',
    topic: 'Getting Started',
    title: 'How AlliDesk Fits Together',
    summary: 'See how Overview, Bookings, Patients, Finance and Practice share one practice day.',
    keywords: ['overview', 'workspace', 'navigation', 'start', 'home'],
    media: {
      kind: 'video',
      src: '/help/videos/getting-started.mp4',
      poster: '/help/videos/getting-started.jpg',
    },
    steps: [
      'Sign in and open Overview. This daily command centre shows today’s bookings, Practice actions and unpaid accounts.',
      'Use Bookings to add appointments on the Day or Week calendar, then open Session Workspace from an appointment.',
      'Open Patients to find a Patient File with Overview, Personal Details, Accounts, Notes and History.',
      'Use Finance to review invoices, confirm and share them, log payments and check Patient Accounts.',
      'Open Practice, then Practice Setup, to keep the practice profile, team, branding, billing, VAT and services up to date.',
      'Return to How AlliDesk Works at the bottom of the menu whenever you need a short guide.',
    ],
  },
  {
    id: 'bookings',
    topic: 'Bookings',
    title: 'Add, Move And Cancel Bookings',
    summary: 'Book from the calendar, change the time, or record a cancellation or no-show.',
    keywords: ['calendar', 'appointment', 'reschedule', 'cancel', 'no show', 'add booking'],
    media: {
      kind: 'video',
      src: '/help/videos/bookings.mp4',
      poster: '/help/videos/bookings.jpg',
    },
    steps: [
      'Open Bookings and choose Day or Week. Use Filters if you need a therapist, location or status.',
      'Click Add Booking, or click an empty time on the calendar. The New Booking panel opens.',
      'Choose Patient, Therapist, Location, Date, Start time and Duration. Use + New Patient if the person is not on file yet, then Save New Patient.',
      'Click Create Booking. The appointment appears on the calendar.',
      'To change the time, open Overview and click Open on that booking. In Edit Booking, change Date, Start time or Duration, then click Save Booking. Checked-in, in-progress and completed bookings cannot be rescheduled from this workspace yet.',
      'To cancel, open Edit Booking, click Cancel, and enter a cancellation reason. Click No Show if the patient did not attend.',
    ],
  },
  {
    id: 'session-process',
    topic: 'The Session Process',
    title: 'Run A Session From Start To Finish',
    summary: 'Open Session Workspace, follow the session status, complete the visit and save a Process Note.',
    keywords: ['session', 'workspace', 'process note', 'completed', 'not started', 'in progress'],
    media: {
      kind: 'video',
      src: '/help/videos/session-process.mp4',
      poster: '/help/videos/session-process.jpg',
    },
    steps: [
      'On Bookings, click the appointment. Session Workspace opens beside the calendar.',
      'Check the session status badge, such as not started, in progress or completed. The full Sessions list can also filter by Not started, In progress and Completed.',
      'Use Notes to add Session Planning, Session Feedback or a Process Note. Click + Add Process Note, write the note, then Save or Complete. Use Skip if a Process Note is not needed.',
      'When the visit is finished, click Completed. Confirm attendance and treatment, then click Complete Session.',
      'If the patient did not attend, use No Show. Use Cancelled only when the session itself should come off the calendar.',
      'After completion, billable work can move to Finance as a draft invoice.',
    ],
  },
  {
    id: 'patients',
    topic: 'Patients',
    title: 'Patient Files And Patient Link',
    summary: 'Open a Patient File, keep details current, and let patients or guardians finish onboarding on Patient Link.',
    keywords: ['patient file', 'patient link', 'guardian', 'onboarding', 'intake'],
    media: {
      kind: 'video',
      src: '/help/videos/patients.mp4',
      poster: '/help/videos/patients.jpg',
    },
    steps: [
      'New patients are created from New Booking with + New Patient. Add a parent or guardian when the patient is a child or teen.',
      'Open Patients, search by name, number, phone or email, then click the patient card to open Patient File.',
      'Use Overview for a snapshot, Personal Details for contact, responsible party, medical aid, alerts and consents, and Notes for Process Notes and Session Feedback.',
      'Keep an email on the patient or guardian so AlliDesk can send confirmations, reminders and Patient Link messages.',
      'Patients and guardians open Patient Link from the email, enter the verification code, and complete Before your visit details when intake is still required.',
      'Internal booking intake notes stay on the Patient File and are never shared through Patient Link.',
    ],
  },
  {
    id: 'notifications-flags',
    topic: 'Notifications & Flags',
    title: 'Emails, To Dos And Payment Flags',
    summary: 'Know which emails patients receive, how Practice actions work, and what orange, red and black flags mean.',
    keywords: ['email', 'reminder', 'invoice', 'statement', 'todo', 'flag', 'overdue'],
    media: {
      kind: 'video',
      src: '/help/videos/notifications-flags.mp4',
      poster: '/help/videos/notifications-flags.jpg',
    },
    steps: [
      'When an email address is stored, patients or guardians can receive appointment booked, appointment reminder, invoice available, statement available and late payment reminder messages.',
      'Open Communication Templates under Practice to choose which of those emails this practice sends, and to set reminder timing. That screen does not send email itself.',
      'On Overview, Practice actions lists unfinished work such as Complete process note, Bill completed session, Confirm invoice and Issue invoice.',
      'Use My To Do’s for your own reminders. Add a to-do and press Enter, and link a patient if the task belongs to someone.',
      'Orange, red and black payment flags appear when monthly statement billing is enabled and an issued invoice stays unpaid across statement cycles.',
      'Open the flag from Patients, Bookings or Finance Patient Accounts to see the unpaid balance and follow it up.',
    ],
  },
  {
    id: 'finance-invoices',
    topic: 'Finance & Invoices',
    title: 'Draft, Issue And Collect Invoices',
    summary: 'Confirm draft invoices, share them, log payments, send statements and keep price lists current.',
    keywords: ['invoice', 'draft', 'payment', 'statement', 'unpaid', 'overdue', 'price list'],
    media: {
      kind: 'video',
      src: '/help/videos/finance-invoices.mp4',
      poster: '/help/videos/finance-invoices.jpg',
    },
    steps: [
      'After a session is completed, create or open the draft invoice from Practice actions or Session Workspace.',
      'Open Finance, then Invoices. Filter by Outstanding, Paid or Late, and select the invoice.',
      'If the draft still needs review, click Mark Ready to Confirm when shown, then Review and confirm. Confirmation allocates the official invoice number.',
      'Click Share Invoice to issue it to Patient Link. Use Generate PDF after the invoice is issued.',
      'Click Add Payment, enter the amount and details, then Log Payment. Open Patient Accounts to Generate Statement.',
      'Keep unpaid and overdue balances on Overview under Unpaid and overdue. Maintain procedure prices in Practice Setup, then Services.',
    ],
  },
  {
    id: 'practice-setup',
    topic: 'Practice Setup',
    title: 'Branding, Services, Team And VAT',
    summary: 'Set the practice identity, services, team profiles and VAT so bookings and invoices stay accurate.',
    keywords: ['branding', 'logo', 'services', 'team', 'therapist', 'vat', 'billing'],
    media: {
      kind: 'video',
      src: '/help/videos/practice-setup.mp4',
      poster: '/help/videos/practice-setup.jpg',
    },
    steps: [
      'Open Practice, then Practice Setup.',
      'Use Practice Profile for the practice name and VAT number, and Locations for the rooms or sites used on bookings.',
      'Open Therapists & Team to add therapist profiles and professional registrations used on the calendar.',
      'Open Branding to upload a logo and set colours for documents, Patient Link and emails.',
      'Open Billing to set billing defaults, payment flags and VAT. Tick VAT registered if needed, enter the VAT percentage, then Save VAT.',
      'Open Services to add price lists and procedures that Bookings and invoices use.',
    ],
  },
]

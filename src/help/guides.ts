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
    summary: 'See how Overview, Bookings, Patients, Finance, Resources and Practice share one practice day.',
    keywords: ['overview', 'workspace', 'navigation', 'start', 'home', 'how it works', "what's new"],
    media: {
      kind: 'video',
      src: '/help/videos/getting-started.mp4',
      poster: '/help/videos/getting-started.jpg',
    },
    steps: [
      'Open Overview and review today’s bookings, the Wrap up today button beside Open calendar when sessions still need wrap-up, Practice actions and unpaid accounts.',
      'Click a booking on Overview to open that week on the calendar, with the appointment highlighted.',
      'Open Bookings to see the calendar and the day’s appointments.',
      'Open Patients to find a Patient File.',
      'Open Finance to review invoices, payments and Patient Accounts.',
      'Open Practice, then Practice Setup, for the profile, team, branding, billing, VAT and services.',
      'Open How it works, below Practice, whenever you need a short guide, the What\'s new list, or Ask AlliDesk.',
    ],
  },
  {
    id: 'bookings',
    topic: 'Bookings',
    title: 'Add, Move And Cancel Bookings',
    summary: 'Book from the calendar, add an intake note or form when needed, change the time, or record a cancellation.',
    keywords: ['calendar', 'appointment', 'reschedule', 'cancel', 'no show', 'add booking', 'intake note', 'forms'],
    media: {
      kind: 'video',
      src: '/help/videos/bookings.mp4',
      poster: '/help/videos/bookings.jpg',
    },
    steps: [
      'Open Bookings and choose Day.',
      'Click Add Booking. The New Booking panel opens.',
      'Choose Cara Nguyen, add the procedure, and set Start time to 15:00.',
      'Click Create Booking. The appointment appears on the calendar.',
      'Click the Cara Nguyen booking on the Day calendar. Open Session Details, click Edit, change Scheduled start to 16:00, then click Save.',
      'Click the appointment, then click Cancelled and enter a cancellation reason. The appointment leaves the Day calendar.',
    ],
  },
  {
    id: 'session-process',
    topic: 'The Session Process',
    title: 'Run A Session From Start To Finish',
    summary: 'Open Session Workspace, save a Process Note, then finish the visit in the session wrap-up.',
    keywords: ['session', 'workspace', 'process note', 'completed', 'not started', 'awaiting completion', 'wrap-up', 'wrap up today', 'wrap up session'],
    media: {
      kind: 'video',
      src: '/help/videos/session-process.mp4',
      poster: '/help/videos/session-process.jpg',
    },
    steps: [
      'On Bookings, click the appointment. Session Workspace opens beside the calendar.',
      'Check the session status badge, such as Not started, Awaiting completion or Completed.',
      'Click + Add Process Note and write the note in plain language.',
      'Click Save draft to keep the Process Note. Use Skip only if a Process Note is not needed.',
      'When the visit is finished, click Completed.',
      'Click Confirm invoice. The invoice is issued automatically. Keep or skip the optional wrap-up steps, then close when the session shows Completed.',
    ],
  },
  {
    id: 'patients',
    topic: 'Patients',
    title: 'Patient Files And Patient Link',
    summary: 'Open a Patient File, copy Patient Link when you need to send it yourself, and keep Case Management notes together.',
    keywords: ['patient file', 'patient link', 'copy patient link', 'guardian', 'onboarding', 'intake', 'forms', 'case management', 'import patients', 'spreadsheet'],
    media: {
      kind: 'video',
      src: '/help/videos/patients.mp4',
      poster: '/help/videos/patients.jpg',
    },
    steps: [
      'Open Patients to see everyone on file for the practice.',
      'Search by name, number, phone or email.',
      'Click the patient card to open Patient File.',
      'Open Personal Details for contact, guardian, medical aid, alerts and consents.',
      'Open Case Management for Process Notes and Session Feedback.',
      'Open History to review the patient record. Use Copy Patient Link to send the link yourself. Patient Link onboarding is sent from the stored email.',
      'To move existing patients across, click Import patients, download the template, check the preview, then import. Send Patient Link emails now or later.',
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
      'Open Communication Templates and review which emails this practice sends: appointment booked, reminders, invoices, statements and late payment reminders.',
      'On Overview, Practice actions lists unfinished work such as Complete process note and wrap-up left from earlier days. Use Wrap up today, beside Open calendar, to finish today’s ended sessions. The button shows how many sessions still need wrap-up, and it hides when that count is zero.',
      'Open My to-dos for your own reminders.',
      'Open Patients and check a payment flag. Orange, red and black flags mean an issued invoice is still unpaid.',
      'Follow the unpaid balance up from the Patient File, Bookings or Finance Patient Accounts.',
      'Patients receive those emails only when an email address is stored for the patient or guardian.',
    ],
  },
  {
    id: 'finance-invoices',
    topic: 'Finance & Invoices',
    title: 'Issue And Collect Invoices',
    summary: 'Finish the session wrap-up to issue the invoice, then log the payment and generate a statement.',
    keywords: ['invoice', 'wrap-up', 'issued', 'payment', 'statement', 'unpaid', 'overdue', 'price list'],
    media: {
      kind: 'video',
      src: '/help/videos/finance-invoices.mp4',
      poster: '/help/videos/finance-invoices.jpg',
    },
    steps: [
      'On Bookings, click Amina Cole’s appointment, then click Completed.',
      'In wrap-up, click Confirm invoice. The invoice is issued and added to the monthly statement.',
      'Keep or skip the optional wrap-up steps, then close.',
      'Open Finance and select the issued invoice.',
      'If a draft invoice still needs a look, check Bill to and From. Use Fix on patient file or Change in Practice Setup when a detail is wrong.',
      'Change the due date if needed, or click + Add a note. Issued invoices stay read-only.',
      'Click Add Payment, check the amount, then click Log Payment.',
      'Open Patient Accounts and click Generate Statement for an unpaid balance.',
    ],
  },
  {
    id: 'practice-setup',
    topic: 'Practice Setup',
    title: 'Branding, Services, Team And VAT',
    summary: 'Set the practice identity, forms, services, team profiles and VAT so bookings and invoices stay accurate.',
    keywords: ['branding', 'logo', 'services', 'team', 'therapist', 'vat', 'billing', 'forms'],
    media: {
      kind: 'video',
      src: '/help/videos/practice-setup.mp4',
      poster: '/help/videos/practice-setup.jpg',
    },
    steps: [
      'Open Practice, then Practice Setup.',
      'Review Practice Profile for the practice name and VAT number.',
      'Open Therapists & Team to check the people who appear on the calendar.',
      'Open Branding to review the logo and colours used on documents and emails.',
      'Open Billing to review billing defaults, payment flags and VAT. Tick VAT registered if needed, enter the VAT percentage, then Save VAT.',
      'Open Services to review the price lists that Bookings and invoices use. Forms holds the questions patients complete on Patient Link or during a booking.',
    ],
  },
]

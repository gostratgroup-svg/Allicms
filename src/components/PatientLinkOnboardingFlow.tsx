import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, Card } from './ui'
import { FormQuestionField } from './PracticeFormFillModal'
import { PatientLinkSignaturePad } from './PatientLinkSignaturePad'
import {
  SOUTH_AFRICAN_PROVINCES,
  emptyOnboardingAnswers,
  formSubmitAnswers,
  intakeSubmitPayload,
  onboardingSteps,
  validateOnboardingStep,
  type PatientLinkOnboardingAnswers,
  type PatientLinkOnboardingForm,
  type PatientLinkOnboardingStepId,
} from '../lib/patientLinkOnboardingFlow'
import { capitalizeDisplayName } from '../lib/patientLinkAccess'
import type { PatientLinkIntake } from '../pages/PatientLinkPortal'

type PatientLinkOnboardingFlowProps = {
  intake: PatientLinkIntake
  logoSrc: string
  practiceName: string
  startStep?: string
  saving: boolean
  onSubmit: (payload: {
    intake: Record<string, string | boolean> | null
    forms: Array<{ formId: string; answers: Array<{ question_key: string; answer_text: string; answer_json: string[] | null }> }>
  }) => Promise<void>
}

function seedAnswers(intake: PatientLinkIntake): PatientLinkOnboardingAnswers {
  const guardianName = intake.guardian?.full_name?.trim() ?? ''
  const patientName = [intake.patient?.preferred_name || intake.patient?.first_name, intake.patient?.last_name].filter(Boolean).join(' ')
  return {
    ...emptyOnboardingAnswers(),
    preferred_name: intake.patient?.preferred_name ?? intake.patient?.first_name ?? '',
    date_of_birth: intake.patient?.date_of_birth ?? '',
    email: intake.patient?.email ?? '',
    phone: intake.patient?.phone ?? '',
    address_line_1: intake.address?.address_line_1 ?? '',
    address_line_2: intake.address?.address_line_2 ?? '',
    suburb: intake.address?.suburb ?? '',
    city: intake.address?.city ?? '',
    province: intake.address?.province ?? '',
    postal_code: intake.address?.postal_code ?? '',
    has_medical_aid: intake.medical_aid?.has_medical_aid ?? null,
    medical_aid_name: intake.medical_aid?.medical_aid_name ?? '',
    medical_aid_number: intake.medical_aid?.medical_aid_number ?? '',
    medical_aid_plan: intake.medical_aid?.medical_aid_plan ?? '',
    medical_aid_dependant_code: intake.medical_aid?.medical_aid_dependant_code ?? '',
    main_member_name: intake.medical_aid?.main_member_name ?? '',
    responsible_choice: guardianName && guardianName !== patientName ? 'someone_else' : guardianName ? 'myself' : '',
    guardian_full_name: intake.guardian?.full_name ?? '',
    guardian_relationship: intake.guardian?.relationship_to_patient ?? '',
    guardian_email: intake.guardian?.email ?? '',
    guardian_phone: intake.guardian?.phone ?? '',
  }
}

function stepTitle(step: PatientLinkOnboardingStepId, forms: PatientLinkOnboardingForm[]) {
  if (step === 'about') return 'What should we call you?'
  if (step === 'contact') return 'How can the practice reach you?'
  if (step === 'address') return 'Where do you live?'
  if (step === 'medical') return 'Do you have medical aid?'
  if (step === 'guardian') return 'Who is responsible for accounts?'
  if (step === 'consent') return 'A quick consent before we finish'
  if (step === 'review') return 'Does this all look right?'
  if (step.startsWith('form:')) return forms.find((form) => `form:${form.form_id}` === step)?.name ?? 'A few more questions'
  return 'Welcome'
}

function stepHelp(step: PatientLinkOnboardingStepId, forms: PatientLinkOnboardingForm[]) {
  if (step === 'about') return 'We’ll use this name on your file. Your date of birth helps the practice prepare.'
  if (step === 'contact') return 'These details are already filled in if the practice has them. Change anything that is out of date.'
  if (step === 'address') return 'This stays with the practice for care and billing.'
  if (step === 'medical') return 'If you have medical aid, we’ll ask for the scheme details next.'
  if (step === 'guardian') return 'Choose yourself if you look after your own account.'
  if (step === 'consent') return 'Tick the consent box, type your full name, then sign in the box.'
  if (step === 'review') return 'You can edit any section before you submit.'
  if (step.startsWith('form:')) return forms.find((form) => `form:${form.form_id}` === step)?.description || 'Please complete these questions so the practice can prepare.'
  return ''
}

export function PatientLinkOnboardingFlow({
  intake,
  logoSrc,
  practiceName,
  startStep,
  saving,
  onSubmit,
}: PatientLinkOnboardingFlowProps) {
  const forms = intake.forms ?? []
  const detailsSubmitted = Boolean(intake.details_submitted)
  const steps = useMemo(() => onboardingSteps({ detailsSubmitted, forms }), [detailsSubmitted, forms])
  const initialIndex = Math.max(0, steps.findIndex((step) => step === startStep))
  const [stepIndex, setStepIndex] = useState(initialIndex === -1 ? 0 : initialIndex)
  const [direction, setDirection] = useState<'forward' | 'back'>('forward')
  const [answers, setAnswers] = useState(() => seedAnswers(intake))
  const [error, setError] = useState('')
  const headingRef = useRef<HTMLHeadingElement>(null)
  const step = steps[stepIndex] ?? 'welcome'
  const firstName = capitalizeDisplayName(intake.patient?.preferred_name?.trim() || intake.patient?.first_name?.trim() || '') || 'there'
  const patientName = [intake.patient?.preferred_name || intake.patient?.first_name, intake.patient?.last_name].filter(Boolean).join(' ')
  const contentSteps = steps.filter((item) => item !== 'welcome')
  const contentIndex = Math.max(1, contentSteps.indexOf(step as Exclude<PatientLinkOnboardingStepId, 'welcome'>) + 1)

  useEffect(() => {
    headingRef.current?.focus()
  }, [step])

  function update<K extends keyof PatientLinkOnboardingAnswers>(key: K, value: PatientLinkOnboardingAnswers[K]) {
    setAnswers((current) => ({ ...current, [key]: value }))
    setError('')
  }

  function goTo(nextIndex: number, nextDirection: 'forward' | 'back') {
    setDirection(nextDirection)
    setStepIndex(Math.max(0, Math.min(steps.length - 1, nextIndex)))
    setError('')
  }

  async function goNext() {
    if (step === 'welcome') {
      goTo(stepIndex + 1, 'forward')
      return
    }
    const message = validateOnboardingStep(step, answers, forms)
    if (message) {
      setError(message)
      return
    }
    if (step === 'review') {
      await onSubmit({
        intake: detailsSubmitted ? null : intakeSubmitPayload(answers, patientName || firstName),
        forms: forms.map((form) => ({ formId: form.form_id, answers: formSubmitAnswers(form, answers) })),
      })
      return
    }
    goTo(stepIndex + 1, 'forward')
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Enter' || event.shiftKey) return
      const target = event.target as HTMLElement | null
      if (target?.tagName === 'TEXTAREA' || target?.tagName === 'BUTTON') return
      event.preventDefault()
      void goNext()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  const currentForm = step.startsWith('form:') ? forms.find((form) => `form:${form.form_id}` === step) : null

  return (
    <Card className="external-patient-link-card external-patient-link-flow">
      {step !== 'welcome' && (
        <div className="external-patient-link-progress" aria-label="Onboarding progress">
          <span>Step {contentIndex} of {contentSteps.length}</span>
          <div className="external-patient-link-progress-track" aria-hidden="true">
            <span style={{ width: `${(contentIndex / contentSteps.length) * 100}%` }} />
          </div>
        </div>
      )}

      <div className={`external-patient-link-flow-step is-${direction}`} key={step}>
        {step === 'welcome' ? (
          <div className="external-patient-link-welcome">
            {logoSrc ? <img src={logoSrc} alt={practiceName} /> : <div className="external-patient-link-logo-fallback">{practiceName.slice(0, 1)}</div>}
            <h2 ref={headingRef} tabIndex={-1}>Welcome, {firstName}!</h2>
            <p>Let's get all your details ready before we get going. It takes about 3 minutes.</p>
            <Button type="button" onClick={() => void goNext()}>Start</Button>
          </div>
        ) : (
          <>
            <span>Before your visit</span>
            <h2 ref={headingRef} tabIndex={-1}>{stepTitle(step, forms)}</h2>
            <p>{stepHelp(step, forms)}</p>

            {step === 'about' && (
              <div className="external-patient-link-flow-fields">
                <label><span>Preferred name</span><input value={answers.preferred_name} onChange={(event) => update('preferred_name', event.target.value)} /></label>
                <label><span>Date of birth</span><input type="date" value={answers.date_of_birth} onChange={(event) => update('date_of_birth', event.target.value)} /></label>
              </div>
            )}

            {step === 'contact' && (
              <div className="external-patient-link-flow-fields">
                <label><span>Email</span><input type="email" value={answers.email} onChange={(event) => update('email', event.target.value)} /></label>
                <label><span>Phone</span><input value={answers.phone} onChange={(event) => update('phone', event.target.value)} /></label>
              </div>
            )}

            {step === 'address' && (
              <div className="external-patient-link-flow-fields">
                <label><span>Address line 1</span><input value={answers.address_line_1} onChange={(event) => update('address_line_1', event.target.value)} /></label>
                <label><span>Address line 2</span><input value={answers.address_line_2} onChange={(event) => update('address_line_2', event.target.value)} /></label>
                <label><span>Suburb</span><input value={answers.suburb} onChange={(event) => update('suburb', event.target.value)} /></label>
                <label><span>City</span><input value={answers.city} onChange={(event) => update('city', event.target.value)} /></label>
                <label>
                  <span>Province</span>
                  <select value={answers.province} onChange={(event) => update('province', event.target.value)}>
                    <option value="">Choose a province</option>
                    {SOUTH_AFRICAN_PROVINCES.map((province) => <option value={province} key={province}>{province}</option>)}
                  </select>
                </label>
                <label><span>Postal code</span><input value={answers.postal_code} onChange={(event) => update('postal_code', event.target.value)} /></label>
              </div>
            )}

            {step === 'medical' && (
              <div className="external-patient-link-flow-fields">
                <div className="external-patient-link-choice-row" role="group" aria-label="Medical aid">
                  <button type="button" className={answers.has_medical_aid === true ? 'is-selected' : ''} onClick={() => update('has_medical_aid', true)}>Yes</button>
                  <button type="button" className={answers.has_medical_aid === false ? 'is-selected' : ''} onClick={() => update('has_medical_aid', false)}>No</button>
                </div>
                {answers.has_medical_aid && (
                  <>
                    <label><span>Scheme</span><input value={answers.medical_aid_name} onChange={(event) => update('medical_aid_name', event.target.value)} /></label>
                    <label><span>Plan</span><input value={answers.medical_aid_plan} onChange={(event) => update('medical_aid_plan', event.target.value)} /></label>
                    <label><span>Member number</span><input value={answers.medical_aid_number} onChange={(event) => update('medical_aid_number', event.target.value)} /></label>
                    <label><span>Dependant code</span><input value={answers.medical_aid_dependant_code} onChange={(event) => update('medical_aid_dependant_code', event.target.value)} /></label>
                    <label><span>Main member</span><input value={answers.main_member_name} onChange={(event) => update('main_member_name', event.target.value)} /></label>
                  </>
                )}
              </div>
            )}

            {step === 'guardian' && (
              <div className="external-patient-link-flow-fields">
                <div className="external-patient-link-choice-row" role="group" aria-label="Responsible person">
                  <button type="button" className={answers.responsible_choice === 'myself' ? 'is-selected' : ''} onClick={() => update('responsible_choice', 'myself')}>Myself</button>
                  <button type="button" className={answers.responsible_choice === 'someone_else' ? 'is-selected' : ''} onClick={() => update('responsible_choice', 'someone_else')}>Someone else</button>
                </div>
                {answers.responsible_choice === 'someone_else' && (
                  <>
                    <label><span>Full name</span><input value={answers.guardian_full_name} onChange={(event) => update('guardian_full_name', event.target.value)} /></label>
                    <label><span>Relationship</span><input value={answers.guardian_relationship} onChange={(event) => update('guardian_relationship', event.target.value)} /></label>
                    <label><span>Email</span><input type="email" value={answers.guardian_email} onChange={(event) => update('guardian_email', event.target.value)} /></label>
                    <label><span>Phone</span><input value={answers.guardian_phone} onChange={(event) => update('guardian_phone', event.target.value)} /></label>
                  </>
                )}
              </div>
            )}

            {currentForm && (
              <div className="external-patient-link-flow-fields">
                {currentForm.questions.map((question) => (
                  <FormQuestionField
                    key={question.question_key}
                    question={question}
                    value={answers.formAnswers[currentForm.form_id]?.[question.question_key]}
                    onChange={(value) => {
                      setAnswers((current) => ({
                        ...current,
                        formAnswers: {
                          ...current.formAnswers,
                          [currentForm.form_id]: {
                            ...(current.formAnswers[currentForm.form_id] ?? {}),
                            [question.question_key]: value,
                          },
                        },
                      }))
                      setError('')
                    }}
                  />
                ))}
              </div>
            )}

            {step === 'consent' && (
              <div className="external-patient-link-flow-fields">
                <label className="external-patient-link-intake-check">
                  <input type="checkbox" checked={answers.popia_accepted} onChange={(event) => update('popia_accepted', event.target.checked)} />
                  <span>I acknowledge the practice POPIA notice and consent to my details being stored and used for my care and billing, and I agree to the practice terms.</span>
                </label>
                <label><span>Full name</span><input value={answers.signed_by_name} onChange={(event) => update('signed_by_name', event.target.value)} autoComplete="name" /></label>
                <div className="external-patient-link-signature-field">
                  <span>Sign here</span>
                  <PatientLinkSignaturePad value={answers.signature_png} onChange={(signature) => update('signature_png', signature)} />
                </div>
              </div>
            )}

            {step === 'review' && (
              <div className="external-patient-link-review">
                {!detailsSubmitted && (
                  <>
                    <ReviewRow title="About you" detail={`${answers.preferred_name} · ${answers.date_of_birth || 'No date of birth'}`} onEdit={() => goTo(steps.indexOf('about'), 'back')} />
                    <ReviewRow title="Contact" detail={[answers.email, answers.phone].filter(Boolean).join(' · ') || 'Not added'} onEdit={() => goTo(steps.indexOf('contact'), 'back')} />
                    <ReviewRow title="Address" detail={[answers.address_line_1, answers.city, answers.province].filter(Boolean).join(', ') || 'Not added'} onEdit={() => goTo(steps.indexOf('address'), 'back')} />
                    <ReviewRow title="Medical aid" detail={answers.has_medical_aid ? `${answers.medical_aid_name} · ${answers.medical_aid_number}` : 'No medical aid'} onEdit={() => goTo(steps.indexOf('medical'), 'back')} />
                    <ReviewRow title="Accounts" detail={answers.responsible_choice === 'myself' ? 'Myself' : answers.guardian_full_name || 'Someone else'} onEdit={() => goTo(steps.indexOf('guardian'), 'back')} />
                    <ReviewRow title="Consent" detail={answers.signed_by_name && answers.signature_png ? `${answers.signed_by_name} · Signed` : 'Not signed'} onEdit={() => goTo(steps.indexOf('consent'), 'back')} />
                  </>
                )}
                {forms.map((form) => (
                  <ReviewRow key={form.form_id} title={form.name} detail="Ready to submit" onEdit={() => goTo(steps.indexOf(`form:${form.form_id}`), 'back')} />
                ))}
              </div>
            )}

            {error && <p className="external-patient-link-flow-error" role="alert">{error}</p>}

            <div className="external-patient-link-flow-actions">
              <Button type="button" variant="secondary" onClick={() => goTo(stepIndex - 1, 'back')}>Back</Button>
              <Button type="button" disabled={saving} onClick={() => void goNext()}>
                {saving ? 'Saving…' : step === 'review' ? 'Submit' : 'Next'}
              </Button>
            </div>
          </>
        )}
      </div>
    </Card>
  )
}

function ReviewRow({ title, detail, onEdit }: { title: string; detail: string; onEdit: () => void }) {
  return (
    <div className="external-patient-link-review-row">
      <div>
        <strong>{title}</strong>
        <span>{detail}</span>
      </div>
      <button type="button" onClick={onEdit}>Edit</button>
    </div>
  )
}

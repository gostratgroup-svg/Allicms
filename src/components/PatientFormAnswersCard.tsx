import { useEffect, useState } from 'react'
import { Card } from './ui'
import { formatFormAnswer, type PatientFormSubmission } from '../lib/practiceForms'
import { isSupabaseConfigured, supabase } from '../lib/supabase'
import { formatClockDateTime } from '../lib/formatTime'

export function PatientFormAnswersCard({
  patientId,
  previewSubmissions,
}: {
  patientId: string | null | undefined
  previewSubmissions?: PatientFormSubmission[]
}) {
  const [submissions, setSubmissions] = useState<PatientFormSubmission[]>(previewSubmissions ?? [])

  useEffect(() => {
    if (previewSubmissions) {
      setSubmissions(previewSubmissions)
      return
    }
    if (!patientId || !isSupabaseConfigured || !supabase) {
      setSubmissions([])
      return
    }
    void supabase.rpc('get_patient_form_submissions', { target_patient_id: patientId }).then((result) => {
      setSubmissions(Array.isArray(result.data) ? result.data as PatientFormSubmission[] : [])
    })
  }, [patientId, previewSubmissions])

  const grouped = submissions.reduce<Record<string, PatientFormSubmission[]>>((groups, submission) => {
    const key = submission.form_name || 'Form'
    groups[key] = [...(groups[key] ?? []), submission]
    return groups
  }, {})

  return (
    <Card className="patient-overview-card patient-form-answers-card">
      <div className="patient-overview-card-heading">
        <div>
          <span>Internal staff view</span>
          <h3>Forms / Onboarding answers</h3>
        </div>
      </div>
      {submissions.length === 0 ? (
        <p>No form answers have been captured yet.</p>
      ) : Object.entries(grouped).map(([formName, items]) => (
        <section key={formName}>
          <strong>{formName}</strong>
          {items.map((submission) => (
            <article className="patient-form-submission" key={submission.id}>
              <span>
                Version {submission.form_version_number} · {submission.captured_by === 'staff' ? `Captured by staff${submission.captured_by_name ? ` (${submission.captured_by_name})` : ''}` : 'Captured by patient'}
                {submission.completed_at ? ` · ${formatClockDateTime(submission.completed_at)}` : ''}
              </span>
              {submission.answers.map((answer) => (
                <div key={`${submission.id}-${answer.question_key}`}>
                  <small>{answer.question_text}</small>
                  <div>{formatFormAnswer(answer)}</div>
                </div>
              ))}
            </article>
          ))}
        </section>
      ))}
    </Card>
  )
}

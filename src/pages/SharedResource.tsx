import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { BrandedDocument } from '../components/resources/BrandedDocument'
import { EmptyState, ErrorState, LoadingState } from '../components/UiState'
import { Button } from '../components/ui'
import { fetchSharedResource, type SharedResourcePayload } from '../lib/resourcesClient'
import {
  fictionalPracticeResources,
  listLineChecked,
  listLineKind,
  listLineText,
  parseListLines,
} from '../lib/resources'
import {
  fictionalPracticeDocumentBranding,
  publicDocumentBranding,
} from '../lib/practiceDocumentBranding'

function ListBody({ body }: { body: string }) {
  return (
    <div className="shared-resource-list">
      {parseListLines(body).map((line, index) => {
        const kind = listLineKind(line)
        if (kind === 'check') {
          return (
            <label key={`${line}-${index}`} className="shared-resource-check">
              <input type="checkbox" checked={listLineChecked(line)} readOnly />
              <span>{listLineText(line)}</span>
            </label>
          )
        }
        if (kind === 'bullet') {
          return <p key={`${line}-${index}`} className="shared-resource-bullet">{listLineText(line)}</p>
        }
        return <p key={`${line}-${index}`}>{line}</p>
      })}
    </div>
  )
}

export function SharedResourcePage() {
  const { token = '' } = useParams()
  const fixture = import.meta.env.DEV && token.startsWith('preview-')
  const [loading, setLoading] = useState(true)
  const [payload, setPayload] = useState<SharedResourcePayload | null>(null)

  useEffect(() => {
    let isMounted = true

    async function load() {
      setLoading(true)

      if (fixture) {
        const resources = fictionalPracticeResources()
        const match = token === 'preview-list'
          ? resources.find((resource) => resource.resource_type === 'list')
          : token === 'preview-document'
            ? resources.find((resource) => resource.resource_type === 'document')
            : resources.find((resource) => resource.share_token === token)
        if (!isMounted) return
        if (!match || !match.is_active) {
          setPayload({ ok: false, error: 'not_found' })
        } else if (match.resource_type === 'list') {
          setPayload({
            ok: true,
            resource_type: 'list',
            title: match.title,
            description: match.description,
            body_text: match.body_text,
          })
        } else if (match.resource_type === 'document') {
          setPayload({
            ok: true,
            resource_type: 'document',
            title: match.title,
            description: match.description,
            body_html: match.body_html,
            branding: fictionalPracticeDocumentBranding(),
          })
        } else {
          setPayload({
            ok: true,
            resource_type: match.resource_type,
            title: match.title,
            description: match.description,
            url: match.source_url ?? undefined,
            original_filename: match.original_filename,
          })
        }
        setLoading(false)
        return
      }

      try {
        const result = await fetchSharedResource(token)
        if (!isMounted) return
        setPayload(result)
        if (result.ok && result.url && result.resource_type !== 'list' && result.resource_type !== 'document') {
          window.location.replace(result.url)
        }
      } catch {
        if (!isMounted) return
        setPayload({ ok: false, error: 'temporarily_unavailable' })
      } finally {
        if (isMounted) setLoading(false)
      }
    }

    void load()
    return () => {
      isMounted = false
    }
  }, [fixture, token])

  if (loading) {
    return (
      <main className="shared-resource-page">
        <LoadingState title="Opening resource" description="Checking this shared practice resource." />
      </main>
    )
  }

  if (!payload?.ok) {
    return (
      <main className="shared-resource-page">
        <ErrorState
          title="Resource unavailable"
          description="This link is invalid, or the practice has archived the resource."
        />
      </main>
    )
  }

  if (payload.resource_type === 'document') {
    return (
      <main className="shared-document-page">
        <BrandedDocument
          title={payload.title ?? 'Practice document'}
          html={payload.body_html ?? ''}
          description={payload.description}
          branding={publicDocumentBranding(payload.branding)}
        />
      </main>
    )
  }

  if (payload.resource_type !== 'list') {
    return (
      <main className="shared-resource-page">
        <section className="shared-resource-card">
          <p>Shared resource</p>
          <h1>{payload.title}</h1>
          {payload.description && <span>{payload.description}</span>}
          {payload.url ? (
            <Button onClick={() => window.location.assign(payload.url!)}>Open resource</Button>
          ) : (
            <EmptyState title="File ready" description="If the download does not start, ask the practice to send the link again." />
          )}
        </section>
      </main>
    )
  }

  return (
    <main className="shared-resource-page">
      <article className="shared-resource-card">
        <p>Shared by your practice</p>
        <h1>{payload.title}</h1>
        {payload.description && <span>{payload.description}</span>}
        <ListBody body={payload.body_text ?? ''} />
      </article>
    </main>
  )
}

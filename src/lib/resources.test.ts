import assert from 'node:assert/strict'
import test from 'node:test'
import {
  CREATABLE_RESOURCE_TYPES,
  documentDraftFromList,
  fictionalPracticeResources,
  filterResources,
  getResourceShareUrl,
  listBodyToDocumentHtml,
  normalizeHttpsUrl,
  parseTags,
  renderResourcesEmailHtml,
  resourceFilterTypes,
  sortResources,
  toShareableResource,
  videoThumbnailUrl,
  visibleResourceTags,
  youtubeVideoId,
} from './resources.ts'

test('share URLs keep files and lists on the public resource route', () => {
  const resources = fictionalPracticeResources()
  const file = resources.find((resource) => resource.resource_type === 'file' && resource.is_active)!
  const list = resources.find((resource) => resource.resource_type === 'list')!
  const document = resources.find((resource) => resource.resource_type === 'document')!
  const link = resources.find((resource) => resource.resource_type === 'link')!
  const video = resources.find((resource) => resource.resource_type === 'video')!

  assert.equal(getResourceShareUrl(file, 'https://app.allidesk.co.za'), `https://app.allidesk.co.za/r/${file.share_token}`)
  assert.equal(getResourceShareUrl(list, 'https://app.allidesk.co.za'), `https://app.allidesk.co.za/r/${list.share_token}`)
  assert.equal(getResourceShareUrl(document, 'https://app.allidesk.co.za'), `https://app.allidesk.co.za/r/${document.share_token}`)
  assert.equal(getResourceShareUrl(link, 'https://app.allidesk.co.za'), link.source_url)
  assert.equal(getResourceShareUrl(video, 'https://app.allidesk.co.za'), video.source_url)
})

test('email HTML lists escaped resource links', () => {
  const html = renderResourcesEmailHtml([
    {
      id: '1',
      title: 'Home <programme>',
      resource_type: 'file',
      description: 'Print & practise',
      shareUrl: 'https://app.allidesk.co.za/r/abc',
    },
  ])

  assert.match(html, /Home &lt;programme&gt;/)
  assert.match(html, /Print &amp; practise/)
  assert.match(html, /href="https:\/\/app.allidesk.co.za\/r\/abc"/)
  assert.equal(html.includes('<programme>'), false)
})

test('search and type filters stay on matching fictional resources', () => {
  const resources = fictionalPracticeResources()
  const speech = filterResources(resources, { query: 'speech', type: 'video', status: 'active' })
  assert.equal(speech.length, 1)
  assert.equal(speech[0]?.title, 'Tongue placement warm-up')

  const archived = filterResources(resources, { status: 'archived' })
  assert.equal(archived.length, 1)
  assert.equal(archived[0]?.is_active, false)
})

test('youtube thumbnails and https normalisation stay predictable', () => {
  assert.equal(youtubeVideoId('https://youtu.be/jNQXAC9IVRw'), 'jNQXAC9IVRw')
  assert.equal(videoThumbnailUrl('https://www.youtube.com/watch?v=jNQXAC9IVRw'), 'https://img.youtube.com/vi/jNQXAC9IVRw/hqdefault.jpg')
  assert.equal(normalizeHttpsUrl('example.org/guide'), 'https://example.org/guide')
  assert.deepEqual(parseTags(' school, sensory, school '), ['school', 'sensory'])
})

test('shareable picker results include a usable URL', () => {
  const resource = fictionalPracticeResources()[0]!
  const shareable = toShareableResource(resource, 'https://app.allidesk.co.za')
  assert.equal(shareable.shareUrl.startsWith('https://app.allidesk.co.za/r/'), true)
})

test('new resources can be documents, files, links or videos, while lists stay filterable when present', () => {
  assert.deepEqual([...CREATABLE_RESOURCE_TYPES], ['document', 'file', 'link', 'video'])
  const resources = fictionalPracticeResources()
  assert.deepEqual(resourceFilterTypes(resources), ['document', 'file', 'link', 'video', 'list'])
  assert.deepEqual(
    resourceFilterTypes(resources.filter((resource) => resource.resource_type !== 'list')),
    ['document', 'file', 'link', 'video'],
  )
})

test('title and updated sorts stay stable for the library table', () => {
  const resources = fictionalPracticeResources().filter((resource) => resource.is_active)
  const byTitle = sortResources(resources, 'title', 'asc')
  assert.equal(byTitle[0]?.title, 'Caregiver guide: busy waiting rooms')
  const byUpdated = sortResources(resources, 'updated', 'desc')
  assert.equal(byUpdated[0]?.title, 'Caregiver guide: busy waiting rooms')
})

test('tag chips keep two labels and count the rest', () => {
  assert.deepEqual(visibleResourceTags(['document', 'regulation', 'caregiver', 'school']), {
    shown: ['document', 'regulation'],
    extra: 2,
  })
})

test('legacy lists can be copied into document HTML without changing the original text', () => {
  const list = fictionalPracticeResources().find((resource) => resource.resource_type === 'list')!
  const html = listBodyToDocumentHtml(list.title, list.body_text)
  assert.match(html, /<h1>Morning regulation checklist<\/h1>/)
  assert.match(html, /<li>☐ Drink water<\/li>/)
  const draft = documentDraftFromList(list)
  assert.equal(draft.resource_type, 'document')
  assert.equal(draft.title, list.title)
  assert.equal(list.resource_type, 'list')
})

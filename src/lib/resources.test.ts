import assert from 'node:assert/strict'
import test from 'node:test'
import {
  fictionalPracticeResources,
  filterResources,
  getResourceShareUrl,
  normalizeHttpsUrl,
  parseTags,
  renderResourcesEmailHtml,
  toShareableResource,
  videoThumbnailUrl,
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

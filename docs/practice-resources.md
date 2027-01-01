# Practice Resources

Practices can keep a library of files, links, videos, in-app lists and branded documents, then share those items with patients.

This change adds a migration file and an Edge Function. Neither has been applied or deployed.

## What staff can do

- Open **Resources** in the sidebar, after Finance and before Practice.
- Search the library and filter by type or active/archived status.
- Add, edit, restore and delete resources. Admin, therapist and receptionist can manage. Every tenant member, including finance, can view.
- Delete asks for confirmation, then soft-deletes the resource. Apply `supabase/migrations/20270101205000_delete_practice_resource.sql` before delete will work in a live practice. This file has not been applied.
- New resources are Documents, Files, Links or Videos. Existing List resources stay available to preview, share, edit and archive, and can be copied into a new Document.
- Copy a share link for a patient email.

Resource types:

| Type | What is stored | What a patient opens |
| --- | --- | --- |
| File | Private object in `practice-resources` | `/r/{token}` on the AlliDesk app |
| Link | HTTPS URL | The URL itself |
| Video | HTTPS URL, YouTube thumbnail when easy | The URL itself |
| List | Legacy plain text or checklist already stored in AlliDesk | `/r/{token}` on the AlliDesk app |
| Document | Sanitized HTML and editor JSON written in AlliDesk | Branded `/r/{token}` page that can be printed or saved as PDF |

## Sharing files without exposing the bucket

The `practice-resources` bucket is private. Patients never receive a storage path or a long-lived public object URL.

1. Each resource gets a 32-byte random share token.
2. The database stores the token for staff copy-and-share, and a SHA-256 hash for lookup.
3. File and list emails use `https://{app}/r/{token}`.
4. That public page calls the `resource-share` Edge Function with the token.
5. The function hashes the token, loads the matching active resource, and:
   - for a file, returns a signed URL that expires after 120 seconds
   - for a list, returns the title and body
   - for a document, returns the sanitized HTML plus public practice branding only
   - for a link or video, returns the original HTTPS URL
6. Archived or unknown tokens return not found.

Anonymous users cannot select `practice_resources` or read the bucket. Tenant RLS still applies to staff reads and writes. Storage paths must stay under `tenant/{tenant_id}/resources/{resource_id}/`.

Deploy `resource-share` with JWT verification turned off, because patients are not signed in. The function still requires the project anon key, which the public page already has.

## Plug into Feedback & Communication

The composer is not on `main` yet, so this library does not send email. When that composer lands:

```tsx
import { ResourcePicker } from '../components/resources/ResourcePicker'
import { renderResourcesEmailHtml, renderResourcesEmailText, type ShareableResource } from '../lib/resources'

const [attachedResources, setAttachedResources] = useState<ShareableResource[]>([])

<ResourcePicker
  selectedIds={attachedResources.map((resource) => resource.id)}
  onChange={setAttachedResources}
/>
```

When sending, append the helpers to the branded email body:

```ts
const html = `${composerHtml}${renderResourcesEmailHtml(attachedResources)}`
const text = `${composerText}\n\n${renderResourcesEmailText(attachedResources)}`
```

`ResourcePicker` returns each chosen resource with a `shareUrl`. Files, lists and documents use the public `/r/{token}` route. Links and videos use their own HTTPS URL.

## Apply later

1. Apply `supabase/migrations/20270101151000_practice_resources.sql` if it is not already applied.
2. Apply `supabase/migrations/20270101180000_practice_resource_documents.sql`.
3. Apply `supabase/migrations/20270101205000_delete_practice_resource.sql` before staff can delete resources.
4. Deploy `supabase/functions/resource-share`.
5. Confirm the public app origin is the same host patients will open, for example `https://app.allidesk.co.za`.

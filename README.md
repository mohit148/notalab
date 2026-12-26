# notalab.

The `.onote` file type and the browser database keep their earlier names, so existing documents and backups still open.

Offline-first scientific document editor: visual editing and Markdown/LaTeX source over one document.

## Run

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # converter, format, sync, Drive and merger tests
npm run build && npm run preview   # production build with offline support
```

Needs Node 20.19 or newer. The app works without any configuration; cloud sync stays hidden until Supabase is set up.

## Google Drive storage (optional)

1. In Google Cloud, enable the **Google Drive API**.
2. Configure the OAuth consent screen with the scope `.../auth/drive.file`, and add yourself as a test user.
3. Create an OAuth client of type *Web application*. Add your app URLs (for example `http://localhost:5173`) under *Authorized JavaScript origins*.
4. Put the client ID in `.env.local` as `VITE_GOOGLE_CLIENT_ID`, restart, then connect from Settings.

Each document is stored as a `.onote` file in a "notalab." folder. Access tokens last about an hour; after that, press Reconnect.

## Supabase (optional)

1. Create a project and run `supabase/schema.sql` once. (If you ran the first version's schema, run `supabase/upgrade-from-v1.sql` instead.)
2. Enable Google under Authentication and add your app URLs to the redirect list.
3. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in `.env.local`.

## Layout

| Path | Contents |
| - | - |
| `src/doc/` | Markdown <-> document converter |
| `src/editor/` | Tiptap nodes, preview renderer, pagination |
| `src/formats/` | `.onote`, LaTeX export and import |
| `src/pdf/` | PDF merger |
| `src/data/` | IndexedDB, sync, Drive, Supabase |
| `src/pages/`, `src/components/`, `src/ui/`, `src/app/` | Interface |

The `.onote` format is described in `docs/onote-format.md`.

## Known limits

- PDF export goes through the browser's print window; choose "Save as PDF".
- LaTeX import covers a subset. Unsupported commands are kept as source and listed.
- PDF attachments are stored as files, not converted into editable text.
- Resizing pages while merging drops clickable links and form fields.
- The merged-PDF preview relies on the browser's PDF viewer; many phones need "Open preview in new tab" or Download.
- Drive has no conditional writes; each version is a new file and superseded ones go to the Drive trash (the last 5 are kept, older ones are deleted). Images are re-uploaded with each version.
- Folders and `.onote` files mirror into Drive from the app. Moving or renaming documents inside Drive is not copied back.
- The PDF writer covers Latin, Greek, Cyrillic, maths and common symbols. Emoji and other scripts are added as pictures.
- Before publishing the Google app, put your contact address in `public/privacy.html`.
- Table cells hold one paragraph; merged cells are not supported.
- Table header rows do not repeat on following PDF pages.
- Deleting a document does not remove its images from local or cloud storage.
- Tested in Chrome only.

No license has been chosen yet.

## Subfolders with Supabase

If your Supabase project was set up before subfolders existed, run `supabase/upgrade-subfolders.sql` once. Without it, documents and folders still sync, but nesting stays on this device.

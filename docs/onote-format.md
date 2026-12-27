# The .onote format, version 1

A ZIP archive.

| Entry | Contents |
| - | - |
| `manifest.json` | `format` ("OpenNote"), `formatVersion`, `document` {id, title, createdAt, updatedAt}, `assets` [{id, path, type, name, size}] |
| `document.json` | `schemaVersion`, `title`, `page`, `starred`, `trashedAt`, `folderId`, `content` (the ProseMirror document). **This is what import restores.** |
| `content.md` | Readable Markdown copy, with asset paths |
| `equations.tex` | All equations, for reference |
| `assets/` | Images (PNG, JPEG, GIF, WebP) and PDF attachments |

Inside `document.json`, images and attachments are referenced as `asset:<id>`, matching `assets[].id`.

Compatibility: readers accept `formatVersion` and `schemaVersion` up to their own and refuse newer files. New versions must keep reading older ones. Unknown extra fields are ignored.

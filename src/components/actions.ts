/** Document actions shared by the dashboard, lists, sidebar and editor. */
import { folderTree } from '../app/folders'
import { db, createDoc, createFolder, moveFolder, deleteDoc, duplicateDoc, restoreDoc, trashDoc, updateDoc } from '../data/db'
import { ACCEPT, importFile } from '../formats/files'
import { parseMarkdown } from '../doc/markdown'
import { navigate, store } from '../app/router'
import { attempt, choose, confirmAction, promptText, toast } from '../ui/notify'

export const openDoc = (id: string) => { store.set('open', id); navigate(`doc/${id}`) }
export const NEW_DOCUMENT = 'opennote:new-document'
/** Asks for the name and setup first; nothing is created until the dialog is confirmed. */
export const newDocument = (folderId: string | null = null) => { window.dispatchEvent(new CustomEvent(NEW_DOCUMENT, { detail: folderId })) }
export const newFolder = async (parentId: string | null = null) => {
  const name = (await promptText('New folder', '', 'Create'))?.trim()
  if (name) await attempt(createFolder(name, parentId))
}
export const renameDoc = async (id: string, current: string) => {
  const title = (await promptText('Rename document', current))?.trim()
  // stamp reloads an open editor so it shows the new title
  if (title) await updateDoc(id, { title: title.slice(0, 500), stamp: ((await db.docs.get(id))?.stamp ?? 0) + 1 })
}
export const toggleStar = async (id: string) => updateDoc(id, { starred: !(await db.docs.get(id))?.starred })
export const moveDoc = async (id: string) => {
  const folders = folderTree(await db.folders.toArray())
  const current = (await db.docs.get(id))?.folderId ?? ''
  const to = await choose('Move to folder', [{ value: '', label: 'No folder' }, ...folders.map(({ folder, depth }) => ({ value: folder.id, label: `${'\u00a0\u00a0\u00a0'.repeat(depth)}${folder.name}` }))], current)
  if (to !== null) await updateDoc(id, { folderId: to || null })
}
export const duplicate = async (id: string) => { if (await duplicateDoc(id)) toast('Document duplicated', 'success') }
export const moveToTrash = async (id: string) => { await trashDoc(id); toast('Moved to Trash') }
export const restore = async (id: string) => { await restoreDoc(id); toast('Restored', 'success') }
export const destroy = async (id: string, title: string) => {
  if (await confirmAction('Delete permanently?', `"${title}" cannot be recovered afterwards.`, 'Delete', true)) await deleteDoc(id)
}

/** Import files, report what happened, and open the result when there is only one. */
export async function importFiles(files: File[], folderId: string | null = null): Promise<{ name: string; id?: string; error?: string; warnings: string[] }[]> {
  const out: { name: string; id?: string; error?: string; warnings: string[] }[] = []
  for (const file of files) {
    try {
      const r = await importFile(file, folderId)
      out.push({ name: file.name, id: r.id, warnings: r.warnings })
    } catch (e) {
      out.push({ name: file.name, error: (e as Error).message, warnings: [] })
    }
  }
  return out
}
export { ACCEPT }

/** First run only: one example document. */
let welcomed: Promise<void> | null = null
export const ensureWelcome = () => (welcomed ??= (async () => {
  if (await db.docs.count()) return
  // not uploaded until edited, so each new device does not add another copy to the cloud
  await createDoc({ title: 'Welcome', dirty: 0, content: parseMarkdown(`# Welcome to notalab.

Write **visually** or in *Markdown* with LaTeX math, such as $e^{i\\pi}+1=0$.

$$
\\mathbf{a} \\cdot \\mathbf{b} = \\sum_{i=1}^{n} a_i b_i
$$

| Action | How |
| - | - |
| Equation | Press the sigma button, or click an equation to edit it |
| Table | Press the table button and pick a size |

\`\`\`python
print("Everything is saved on this device")
\`\`\`
`) })
})())

export const dropDoc = (id: string, folderId: string | null) => attempt(updateDoc(id, { folderId }))
export const dropFolder = (id: string, parentId: string | null) => attempt(moveFolder(id, parentId).then((ok) => {
  if (!ok) toast('A folder cannot go inside itself.', 'error')
}))
export const chooseFolderParent = async (id: string) => {
  const rows = folderTree(await db.folders.toArray())
  const self = rows.findIndex((r) => r.folder.id === id)
  let end = self + 1
  while (end < rows.length && rows[end].depth > rows[self].depth) end++
  const to = await choose('Move folder into', [{ value: '', label: 'Top level' },
    ...[...rows.slice(0, self), ...rows.slice(end)].map(({ folder, depth }) => ({ value: folder.id, label: `${'\u00a0\u00a0\u00a0'.repeat(depth)}${folder.name}` }))],
    (await db.folders.get(id))?.parentId ?? '')
  if (to !== null) await dropFolder(id, to || null)
}
/** Files dropped from the computer onto a list or folder. */
export const dropFiles = async (files: File[], folderId: string | null = null) => {
  for (const r of await importFiles(files, folderId))
    toast(r.error ? `${r.name}: ${r.error}` : `Imported ${r.name}`, r.error ? 'error' : 'success')
}

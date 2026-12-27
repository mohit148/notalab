import type { Folder } from '../data/db'

export interface TreeRow { folder: Folder; depth: number }

/**
 * Folders in tree order. A folder whose parent is gone, or that sits in a loop
 * (two devices can each move one into the other), is shown at the top level.
 */
export function folderTree(all: Folder[]): TreeRow[] {
  const live = all.filter((f) => !f.deleted).sort((a, b) => a.name.localeCompare(b.name))
  const ids = new Set(live.map((f) => f.id))
  const rows: TreeRow[] = []
  const seen = new Set<string>()
  const add = (folder: Folder, depth: number) => {
    if (seen.has(folder.id)) return
    seen.add(folder.id)
    rows.push({ folder, depth })
    for (const child of live) if (child.parentId === folder.id) add(child, depth + 1)
  }
  for (const f of live) if (!f.parentId || !ids.has(f.parentId)) add(f, 0)
  for (const f of live) add(f, 0)
  return rows
}

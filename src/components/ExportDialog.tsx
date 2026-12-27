import { useState } from 'react'
import { unzipSync } from 'fflate'
import { FileArchive, FileText, FileType, LoaderCircle } from 'lucide-react'
import { Modal } from '../ui/Modal'
import { toast } from '../ui/notify'
import { download, exportOnote, exportZip, fileName, type ExportDoc } from '../formats/files'
import { toHtml } from '../editor/render'
import { pagedHtml, renderPdf } from '../editor/print'

const formats = [
  { key: 'pdf', icon: FileText, name: 'PDF', ext: '.pdf', text: 'Permanent: looks the same everywhere. Best for sharing and printing, but cannot be edited again here.' },
  { key: 'latex', icon: FileType, name: 'LaTeX', ext: '.tex', text: 'For Overleaf or any TeX editor. Keeps text, maths, tables and code, but not the whole layout, such as paper style. With images, downloads as a .zip.' },
  { key: 'nnote', icon: FileArchive, name: 'notalab. file', ext: '.nnote', text: 'Keeps everything. Import it into notalab. and carry on exactly where you left off. Best for backups.' },
] as const

export function ExportDialog({ doc, onClose }: { doc: ExportDoc; onClose: () => void }) {
  const [busy, setBusy] = useState<string | null>(null)
  const run = async (key: string, close: () => void) => {
    setBusy(key)
    try {
      const name = fileName(doc.title)
      if (key === 'pdf') {
        const pdf = await renderPdf(pagedHtml(doc.title, await toHtml(doc.content), doc.page), { title: doc.title, style: doc.page.style })
        download(pdf.bytes as BlobPart, `${name}.pdf`, 'application/pdf')
        if (pdf.rasterized) toast('Some characters (such as emoji) are not in the PDF fonts and were added as pictures.')
      }
      else if (key === 'nnote') download((await exportOnote(doc)) as BlobPart, `${name}.nnote`, 'application/zip')
      else {
        const zip = await exportZip(doc, 'latex')
        const files = unzipSync(zip)
        // a single file is friendlier than a ZIP; images need the ZIP
        if (Object.keys(files).some((f) => f.startsWith('assets/'))) download(zip as BlobPart, `${name} LaTeX.zip`, 'application/zip')
        else download(files['main.tex'] as BlobPart, `${name}.tex`, 'application/x-tex')
      }
      toast('Export downloaded', 'success')
      close()
    } catch (e) {
      console.error(e)
      toast(`Export failed: ${(e as Error).message}`, 'error')
    } finally {
      setBusy(null)
    }
  }
  return (
    <Modal title={`Export “${doc.title || 'Untitled'}”`} onClose={onClose}>
      {(close) => (
        <div className="export-list">
          {formats.map((f) => (
            <button key={f.key} disabled={!!busy} onClick={() => void run(f.key, close)}>
              {busy === f.key ? <LoaderCircle className="spin" size={22} /> : <f.icon size={22} />}
              <span><strong>{f.name} <em>{f.ext}</em></strong><small>{f.text}</small></span>
            </button>
          ))}
        </div>
      )}
    </Modal>
  )
}

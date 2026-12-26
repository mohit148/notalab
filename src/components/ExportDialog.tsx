import { useState } from 'react'
import { FileArchive, FileCode, FileText, FileType, LoaderCircle } from 'lucide-react'
import { Modal } from '../ui/Modal'
import { toast } from '../ui/notify'
import { download, exportOnote, exportZip, fileName, type ExportDoc } from '../formats/files'
import { toHtml } from '../editor/render'
import { pagedHtml, renderPdf } from '../editor/print'

const formats = [
  { key: 'pdf', icon: FileText, name: 'PDF', ext: '.pdf', text: 'Paginated, with selectable text. Downloads with the document’s name.' },
  { key: 'onote', icon: FileArchive, name: 'notalab. package', ext: '.onote', text: 'The complete document. Best for backup and moving between devices.' },
  { key: 'source', icon: FileCode, name: 'Markdown + LaTeX', ext: '.zip', text: 'content.md, main.tex and images.' },
  { key: 'latex', icon: FileType, name: 'LaTeX project', ext: '.zip', text: 'main.tex and images for Overleaf or a local TeX install.' },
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
      else if (key === 'onote') download((await exportOnote(doc)) as BlobPart, `${name}.onote`, 'application/zip')
      else download((await exportZip(doc, key as 'source' | 'latex')) as BlobPart, `${name} ${key === 'latex' ? 'LaTeX' : 'source'}.zip`, 'application/zip')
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

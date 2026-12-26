import { ArrowRight, FileUp } from 'lucide-react'
import type { DocRecord } from '../data/db'
import { navigate } from '../app/router'
import { DocumentList } from '../components/DocumentList'
import { dropFiles } from '../components/actions'
import { drop } from '../ui/dnd'

export function Dashboard({ docs, onImport, onExport }: {
  docs: DocRecord[] | undefined; onImport: (accept?: string) => void; onExport: (d: DocRecord) => void
}) {
  const active = docs?.filter((d) => !d.trashedAt) ?? []
  return (
    <div className="page dashboard" {...drop({}, (files) => dropFiles(files))}>
      <div className="page-head">
        <h1>Home</h1>
        <button onClick={() => onImport()}><FileUp size={16} />Import</button>
      </div>
      <section className="panel">
        <header><h2>Recent documents</h2><button className="link" onClick={() => navigate('documents')}>View all <ArrowRight size={15} /></button></header>
        {docs && <DocumentList docs={active.slice(0, 8)} onExport={onExport} empty="No documents yet. Press New Document, or drop files here." />}
      </section>
      <p className="muted"><a href="/privacy.html" target="_blank" rel="noreferrer">Privacy policy</a></p>
    </div>
  )
}

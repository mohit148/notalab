import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  Cloud, CloudOff, Combine, FileText, Folder, Home, Menu as MenuIcon, Moon, PanelLeftClose, PanelLeftOpen, Plus,
  Search, Settings, Star, Sun, Trash2, User,
} from 'lucide-react'
import { db, type DocRecord } from '../data/db'
import { formatBytes } from '../data/assets'
import { signIn } from '../data/supabase'
import { navigate } from '../app/router'
import { syncLabel, type Cloud as CloudState } from '../app/useCloud'
import { Menu } from '../ui/Menu'
import { SyncStatus } from './SyncStatus'
import { attempt } from '../ui/notify'
import { DOC, FOLDER, drag, drop } from '../ui/dnd'
import { folderTree } from '../app/folders'
import { openDemo, toggleStar, moveToTrash, dropDoc, dropFiles, dropFolder, newDocument, openDoc } from './actions'

const textOf = (n: any): string => (n.text ?? n.attrs?.latex ?? '') + (n.content?.map(textOf).join(' ') ?? '')

function SearchBox({ docs }: { docs: DocRecord[] }) {
  const [q, setQ] = useState('')
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const needle = q.trim().toLowerCase()
  const hits = needle ? docs.filter((d) => !d.trashedAt && `${d.title} ${textOf(d.content)}`.toLowerCase().includes(needle)).slice(0, 8) : []
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'f') { e.preventDefault(); input.current!.focus() }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  const open = (d: DocRecord) => { setQ(''); input.current!.blur(); openDoc(d.id) }
  return (
    <div className="search" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setQ('') }}>
      <Search size={15} />
      <input ref={input} type="search" placeholder="Search documents" aria-label="Search documents" title="Ctrl+Shift+F" value={q}
        onChange={(e) => { setQ(e.target.value); setActive(0) }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setQ('')
          if (e.key === 'ArrowDown') { e.preventDefault(); setActive(Math.min(active + 1, hits.length - 1)) }
          if (e.key === 'ArrowUp') { e.preventDefault(); setActive(Math.max(active - 1, 0)) }
          if (e.key === 'Enter' && hits[active]) open(hits[active])
        }} />
      {needle && (
        <div className="menu results-menu">
          {hits.length ? hits.map((d, i) => <button key={d.id} className={i === active ? 'active' : ''} onClick={() => open(d)}><FileText size={15} />{d.title || 'Untitled'}</button>)
            : <p className="muted">No matching documents.</p>}
        </div>
      )}
    </div>
  )
}

export function TopBar({ docs, cloud, theme, setTheme, onSidebar }: {
  docs: DocRecord[]; cloud: CloudState; theme: string; setTheme: (t: string) => void; onSidebar: () => void
}) {
  const email = cloud.session?.user.email ?? cloud.account?.email
  return (
    <header className="topbar">
      <button className="icon-btn mobile-only" aria-label="Open navigation" title="Navigation" onClick={onSidebar}><MenuIcon size={19} /></button>
      <button className="brand" aria-label="notalab. home" onClick={() => navigate('')}><span aria-hidden="true">notalab<b>.</b></span></button>
      <span className="spacer" />
      <SearchBox docs={docs} />
      <span className="spacer desktop-only" />
      <button className="icon-btn mobile-only" title="New document" aria-label="New document" onClick={() => void newDocument()}><Plus size={18} /></button>
      <SyncStatus docs={docs} cloud={cloud} />
      <button className="icon-btn" title="Toggle theme" aria-label="Toggle theme" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
        {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
      </button>
      <Menu title="Account and settings" className="avatar" align="right" label={email ? email[0].toUpperCase() : <User size={17} />}>
        {(close) => (
          <>
            <p className="muted">{email ?? 'Working locally'}</p>
            <button role="menuitem" onClick={() => { close(); navigate('settings') }}><Settings size={16} />Settings</button>
            <button role="menuitem" onClick={() => { close(); void openDemo() }}><FileText size={16} />Open demo page</button>
            {cloud.supabaseAvailable && !cloud.session && <button role="menuitem" onClick={() => { close(); void attempt(Promise.resolve(signIn())) }}><User size={16} />Sign in with Google</button>}
            {cloud.session && <button role="menuitem" onClick={() => { close(); void attempt(cloud.signOut()) }}><User size={16} />Sign out</button>}
          </>
        )}
      </Menu>
    </header>
  )
}

export function Sidebar({ page, arg, cloud, collapsed, onCollapse }: {
  page: string; arg: string | null; cloud: CloudState; collapsed: boolean; onCollapse?: () => void
}) {
  const folders = folderTree(useLiveQuery(() => db.folders.toArray(), []) ?? [])
  const item = (Icon: typeof Home, label: string, path: string, active = page === path) => (
    <button key={path} className={active ? 'active' : ''} aria-current={active ? 'page' : undefined} title={label} onClick={() => navigate(path)}>
      <Icon size={17} /><span>{label}</span>
    </button>
  )
  const CloudIcon = cloud.provider === 'none' || !cloud.online ? CloudOff : Cloud
  const a = cloud.provider === 'drive' ? cloud.account : null
  return (
    <aside className="sidebar">
      <button className="primary new" title="New document" onClick={() => void newDocument()}><Plus size={17} /><span>New Document</span></button>
      <nav aria-label="Library">
        {item(Home, 'Home', '')}
        <div {...drop({ [DOC]: (id) => dropDoc(id, null) }, (files) => dropFiles(files))}>{item(FileText, 'Documents', 'documents')}</div>
        <div {...drop({ [FOLDER]: (id) => dropFolder(id, null) })}>{item(Folder, 'Folders', 'folders')}</div>
        <div className="subfolders">
          {folders.map(({ folder: f, depth }) => (
            <div key={f.id} style={{ paddingLeft: depth * 14 }} {...drag(FOLDER, f.id)}
              {...drop({ [DOC]: (id) => dropDoc(id, f.id), [FOLDER]: (id) => dropFolder(id, f.id) }, (files) => dropFiles(files, f.id))}>
              {item(Folder, f.name, `folder/${f.id}`, page === 'folder' && arg === f.id)}
            </div>
          ))}
        </div>
        {item(Combine, 'PDF Merger', 'pdf')}
        <hr />
        <div {...drop({ [DOC]: async (id) => { if (!(await db.docs.get(id))?.starred) await toggleStar(id) } })}>{item(Star, 'Starred', 'starred')}</div>
        <div {...drop({ [DOC]: (id) => moveToTrash(id) })}>{item(Trash2, 'Trash', 'trash')}</div>
      </nav>
      <button className="cloud" title={syncLabel(cloud)} onClick={() => navigate('settings')}>
        <CloudIcon size={18} />
        <span>
          <strong>{cloud.provider === 'drive' ? 'Google Drive' : cloud.provider === 'supabase' ? 'notalab. cloud' : 'Local storage'}</strong>
          <small>{syncLabel(cloud)}</small>
          {a?.limit ? <><small>{formatBytes(a.used ?? 0)} of {formatBytes(a.limit)}</small><progress value={a.used} max={a.limit} /></> : null}
        </span>
      </button>
      {onCollapse && <button className="collapse desktop-only" title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-label="Toggle sidebar" onClick={onCollapse}>
        {collapsed ? <PanelLeftOpen size={17} /> : <><PanelLeftClose size={17} /><span>Collapse</span></>}
      </button>}
    </aside>
  )
}

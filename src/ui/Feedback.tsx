import { useState, useSyncExternalStore } from 'react'
import { CircleAlert, CircleCheck, Info } from 'lucide-react'
import { dismiss, snapshot, state, subscribe, type Ask } from './notify'
import { Modal } from './Modal'

function Question({ ask }: { ask: Ask }) {
  const [value, setValue] = useState(ask.value ?? '')
  return (
    <Modal title={ask.title} onClose={() => ask.resolve(null)}>
      {(close) => (
        <form onSubmit={(e) => { e.preventDefault(); ask.resolve(value) }}>
          {ask.message && <p>{ask.message}</p>}
          {ask.options
            ? <select autoFocus value={value} onChange={(e) => setValue(e.target.value)} aria-label={ask.title}>
                {ask.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            : ask.value !== undefined && <input autoFocus value={value} onChange={(e) => setValue(e.target.value)} aria-label={ask.title} />}
          <menu>
            <button type="button" onClick={() => close()}>Cancel</button>
            <button className={ask.danger ? 'danger' : 'primary'}>{ask.confirm}</button>
          </menu>
        </form>
      )}
    </Modal>
  )
}

export function Feedback() {
  useSyncExternalStore(subscribe, snapshot)
  const icons = { success: CircleCheck, error: CircleAlert, info: Info }
  return (
    <>
      {state.ask && <Question key={state.ask.title + state.ask.message} ask={state.ask} />}
      <div className="toasts" aria-live="polite">
        {state.toasts.map((t) => {
          const Icon = icons[t.kind]
          return <button key={t.id} className={`toast ${t.kind}`} onClick={() => dismiss(t.id)}><Icon size={17} />{t.text}</button>
        })}
      </div>
    </>
  )
}

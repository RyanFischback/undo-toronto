import { useEffect, useState } from 'react'
import { configError, supabase, type CityEvent } from './supabase'
import './index.css'

function App() {
  const [error, setError] = useState<string | null>(configError)
  const [rows, setRows] = useState<CityEvent[]>([])
  const [status, setStatus] = useState('Connecting…')

  useEffect(() => {
    if (!supabase) return
    const db = supabase
    ;(async () => {
      const ins = await db.from('events').insert({ kind: 'ping', client_id: 'smoke-test' })
      if (ins.error) return setError(`Insert failed: ${ins.error.message}`)
      const sel = await db.from('events').select('*').order('id', { ascending: false }).limit(5)
      if (sel.error) return setError(`Read failed: ${sel.error.message}`)
      setRows(sel.data as CityEvent[])
      setStatus('Database OK: wrote one row, read it back.')
    })()
  }, [])

  return (
    <main className="app">
      {error && <div className="banner" role="alert">⚠ {error}</div>}
      <h1>Undo Toronto</h1>
      <p>{error ? 'Not connected.' : status}</p>
      <ul className="rows">
        {rows.map((r) => (
          <li key={r.id}>
            #{r.id} {r.kind} · {new Date(r.created_at).toLocaleTimeString()}
          </li>
        ))}
      </ul>
    </main>
  )
}

export default App

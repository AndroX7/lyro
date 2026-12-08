import { useState } from 'react'
import { login } from '../lib/auth'

/** Shown instead of the editor until someone logs in. Accounts are added by hand in Supabase. */
export function LoginScreen() {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(await login(username, password))
    setBusy(false)
  }

  return (
    <div className="login">
      <form className="login-card" onSubmit={submit}>
        <div className="brand"><div className="brand-mark">L</div>Lyro</div>
        <h1>Log in</h1>
        <p className="help">Use the username (or email) and password you were given.</p>
        <label className="field">
          <span className="lbl">Username or email</span>
          <input className="in" autoFocus autoComplete="username" autoCapitalize="none" spellCheck={false}
            value={username} onChange={e => setUsername(e.target.value)} />
        </label>
        <label className="field">
          <span className="lbl">Password</span>
          <input className="in" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} />
        </label>
        {error && <p className="login-err" role="alert">{error}</p>}
        <button className="btn primary tall" type="submit" disabled={busy || !username || !password}>{busy ? 'Logging in…' : 'Log in'}</button>
        <a className="login-docs" href="/docs" target="_blank" rel="noopener">New to Lyro? Read the docs →</a>
      </form>
    </div>
  )
}

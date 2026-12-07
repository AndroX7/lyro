import { create } from 'zustand'
import type { User } from '@supabase/supabase-js'
import { supabase } from './supabase'

/**
 * Login with username + password. Accounts are created by hand in Supabase
 * (Authentication → Users → Add user) as `<username>@lyro.local`; there is no sign-up page.
 * A full email typed in the username field is used as-is, for accounts on another address.
 * Without Supabase configured (local dev) the app runs without a login.
 */

export const LOGIN_DOMAIN = 'lyro.local'
export const loginRequired = !!supabase

export const usernameToEmail = (username: string) => {
  const u = username.trim().toLowerCase()
  return u.includes('@') ? u : `${u}@${LOGIN_DOMAIN}`
}
export const usernameOf = (user: User | null) => user?.email?.replace(new RegExp(`@${LOGIN_DOMAIN.replace('.', '\\.')}$`), '') ?? ''

interface AuthState {
  status: 'loading' | 'signed-out' | 'signed-in'
  user: User | null
}

export const useAuth = create<AuthState>(() => ({ status: loginRequired ? 'loading' : 'signed-in', user: null }))

/** A real account; the anonymous sessions older versions created do not count. */
const accountOf = (user: User | undefined | null) => (user && !user.is_anonymous ? user : null)

export async function initAuth() {
  if (!supabase) return
  supabase.auth.onAuthStateChange((_event, session) => {
    const user = accountOf(session?.user)
    useAuth.setState({ status: user ? 'signed-in' : 'signed-out', user })
  })
  const { data } = await supabase.auth.getSession()
  // drop a leftover anonymous session so it never owns new links
  if (data.session?.user.is_anonymous) await supabase.auth.signOut({ scope: 'local' }).catch(() => {})
  const user = accountOf(data.session?.user)
  useAuth.setState({ status: user ? 'signed-in' : 'signed-out', user })
}

export async function login(username: string, password: string): Promise<string | null> {
  if (!supabase) return null
  const u = username.trim()
  // a username, or a full email address; the password may contain anything
  const ok = u.includes('@') ? /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(u) : /^[a-z0-9._+-]{1,64}$/i.test(u)
  if (!ok) return u.includes('@') ? 'That email address looks incomplete.' : 'Usernames have no spaces. Use letters, numbers, dot, dash or underscore, or your full email.'
  if (!password) return 'Enter your password.'
  const { error } = await supabase.auth.signInWithPassword({ email: usernameToEmail(username), password })
  if (!error) return null
  if (/invalid login credentials/i.test(error.message)) return 'Wrong username or password.'
  if (/email not confirmed/i.test(error.message)) return 'This account is not confirmed yet. Tick "Auto Confirm User" when adding it in Supabase.'
  if (/fetch|network/i.test(error.message)) return 'Could not reach the server. Check your connection.'
  return error.message
}

export async function logout() {
  await supabase?.auth.signOut().catch(() => {})
}

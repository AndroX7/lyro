import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined

/** null when the Supabase env vars are not set; live links then use the local dev server. */
export const supabase = url && key ? createClient(url, key) : null

export const RENDERS_BUCKET = 'renders'
/** Realtime channel the editor pings after each publish; the OBS player re-fetches on it. */
export const liveChannel = (id: string) => `live:${id}`
/** Private channel the server broadcasts takes on (only the database may send; anyone with the id may listen). */
export const deckChannel = (id: string) => `deck:${id}`

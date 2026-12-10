import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const configError =
  !url || !anonKey
    ? 'Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY. Set them in .env.local or in Vercel project settings.'
    : null

export const supabase: SupabaseClient | null = configError ? null : createClient(url!, anonKey!)

export type CityEvent = {
  id: number
  created_at: string
  kind: 'demolish' | 'rewind' | 'ping' | 'react' // react: block = emoji index 0..3
  block: number | null
  client_id: string | null
  name?: string | null // the player's chosen name (1-20 chars), shown in history and the leaderboard
}

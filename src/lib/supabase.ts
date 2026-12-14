import { createClient } from '@supabase/supabase-js'
const url = import.meta.env.VITE_SUPABASE_URL, key = import.meta.env.VITE_SUPABASE_ANON_KEY
if (!url || !key) throw new Error('Missing VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY — copy .env.example to .env')
export const supabase = createClient(url, key)
export const fmtQty = (n: number) => new Intl.NumberFormat('sr-RS', { maximumFractionDigits: 3 }).format(n)

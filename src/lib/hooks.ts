import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { supabase } from './supabase'
import { t } from '../i18n/sr'
import { COMPANY } from '../config'
import type { Company } from './deliveryPdf'

export const inputCls = 'field mt-1 w-full'
export const fmtDate = (s: string) => new Date(s).toLocaleString('sr-RS')

export type Opt = { id: string; name: string }
export type Wh = { id: string; code: string; name: string }
export type Loc = { id: string; code: string; loc_type: string; warehouse_id: string; warehouses: { name: string } | null }
export type NameTable = 'manufacturers' | 'product_categories'
export type NameKey = 'manufacturers' | 'categories'

export function dbError(e: unknown): string {
  const x = e as { code?: string; message?: string }
  if (x?.code === '23503') return t.opts.inUse
  if (x?.code === '23505') return t.opts.duplicate
  return x?.message ?? String(e)
}

export const useNames = (table: NameTable, key: NameKey) =>
  useQuery({ queryKey: [key], queryFn: async () => {
    const { data, error } = await supabase.from(table).select('id, name').order('name'); if (error) throw error
    return data as Opt[] } })
export const useManufacturers = () => useNames('manufacturers', 'manufacturers')
export const useCategories = () => useNames('product_categories', 'categories')

export const useWarehouses = () =>
  useQuery({ queryKey: ['warehouses'], queryFn: async () => {
    const { data, error } = await supabase.from('warehouses').select('id, code, name').eq('active', true).order('code'); if (error) throw error
    return data as Wh[] } })

export const useLocations = () =>
  useQuery({ queryKey: ['locations'], queryFn: async () => {
    const { data, error } = await supabase.from('storage_locations').select('id, code, loc_type, warehouse_id, warehouses(name)').eq('active', true).order('code'); if (error) throw error
    return data as unknown as Loc[] } })

export const UNITS = ['kom', 'kutija', 'm', 'kg', 'l']

export type CompanyRow = { name: string; address: string; tax_id: string; phone: string }
export const useCompanyRow = () =>
  useQuery({ queryKey: ['company'], queryFn: async () => {
    const { data, error } = await supabase.from('company_settings').select('name, address, tax_id, phone').maybeSingle(); if (error) throw error
    return data as CompanyRow | null } })
// shape used by the PDF; falls back to src/config.ts until the table is readable
export function useCompany(): Company {
  const { data } = useCompanyRow()
  // memoised: a new object every render would make effects that depend on it loop
  return useMemo(() => data ? { name: data.name, address: data.address, taxId: data.tax_id, phone: data.phone } : COMPANY, [data])
}

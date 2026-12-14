// CSV for Serbian Excel: UTF-8 with BOM (so č ć š ž đ survive), ";" as separator, decimal comma, CRLF line ends.
export type CsvValue = string | number | null | undefined

const cell = (v: CsvValue) => typeof v === 'number' ? String(v).replace('.', ',') : `"${String(v ?? '').replace(/"/g, '""')}"`

export function downloadCsv(name: string, head: string[], rows: CsvValue[][]) {
  const csv = '﻿' + [head, ...rows].map(r => r.map(cell).join(';')).join('\r\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  a.download = `${name}-${new Date().toISOString().slice(0, 10)}.csv`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}

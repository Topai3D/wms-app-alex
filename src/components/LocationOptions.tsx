import { type Loc } from '../lib/hooks'
import { t } from '../i18n/sr'
type G = { name: string; locs: Loc[] }
// <option>s grouped by warehouse. withWarehouse: values are "w:<id>" (whole warehouse) / "l:<id>"; otherwise plain location ids.
export default function LocationOptions({ locs, withWarehouse }: { locs: Loc[]; withWarehouse?: boolean }) {
  const groups = new Map<string, G>()
  // racks never hold stock themselves (their pallet slots do), so they are not offered as a place
  for (const l of locs) { if (l.loc_type === 'rack') continue; const g: G = groups.get(l.warehouse_id) ?? { name: l.warehouses?.name ?? '', locs: [] }; g.locs.push(l); groups.set(l.warehouse_id, g) }
  return <>{[...groups.entries()].map(([wid, g]) => (
    <optgroup key={wid} label={g.name}>
      {withWarehouse && <option value={`w:${wid}`}>{t.opts.entire} — {g.name}</option>}
      {g.locs.map(l => <option key={l.id} value={withWarehouse ? `l:${l.id}` : l.id}>{l.code}</option>)}
    </optgroup>))}</>
}

// The asset picker of the asset documents. It lists only the assets the server will accept for that step, and says what to do
// when there is none, so a save is not refused for a reason the person could not see.
import { alist } from '../../lib/assetApi';
import type { Option } from '../../lib/assetApi';
import { useLoad } from '../../lib/useLoad';
import { OptionSelect } from '../mfg/Kit';
import { s } from './Shared';

/** The statuses each step accepts (the server enforces the same), and what to say when no asset has one. */
const ASSET_USE = {
  capitalise: { statuses: ['CWIP'], none: 'No asset is waiting to be capitalised. Add it on Asset Master first.' },
  allocate: { statuses: ['ACTIVE', 'IDLE'], none: 'No asset is in service yet. Capitalise it first (Assets › Capitalisation).' },
  transfer: { statuses: ['ACTIVE', 'IDLE'], none: 'No asset is in service yet. Capitalise it first (Assets › Capitalisation).' },
  dispose: { statuses: ['ACTIVE', 'IDLE', 'UNDER_MAINT'], none: 'No capitalised asset yet. Capitalise it first (Assets › Capitalisation).' },
  any: { statuses: ['CWIP', 'ACTIVE', 'IDLE', 'UNDER_MAINT'], none: 'No asset in this plant yet.' },
};
export type AssetUse = keyof typeof ASSET_USE;

export function useAssetChoices(use: AssetUse) {
  const rows = useLoad(async () => (await alist('/assets/lookup', { size: 200 })).rows, []);
  const rule = ASSET_USE[use];
  const options: Option[] = (rows.data ?? [])
    .filter((r) => rule.statuses.includes(s(r.status)))
    .map((r) => ({ id: s(r.id), label: `${s(r.assetNo)} · ${s(r.name)}` }));
  const hint = rows.error ? rows.error : !rows.loading && options.length === 0 ? rule.none : '';
  return { options, hint };
}

export function AssetPick({
  id,
  use,
  value,
  onChange,
  keep,
}: {
  id: string;
  use: AssetUse;
  value: string;
  onChange: (v: string) => void;
  /** the asset a document being edited already has */
  keep?: Option;
}) {
  const { options, hint } = useAssetChoices(use);
  const all = keep && !options.some((o) => o.id === keep.id) ? [keep, ...options] : options;
  return (
    <>
      <OptionSelect id={id} value={value} options={all} onChange={onChange} />
      {hint && all.length === 0 ? <div className="hint">{hint}</div> : null}
    </>
  );
}

// RFQ: "+ Add New Part" (Engineering / CDM report 12221, §4C). A small form that saves a new part straight into the
// Item / SKU Master and hands it back to the RFQ line, so the Sales user never leaves the RFQ or loses what they typed.
import { useState } from 'react';
import { ErrorMessage } from '../../components/ErrorMessage';
import { Modal } from '../../components/Modal';
import { toUiError } from '../../lib/errors';
import { createRecord } from '../generic/engineApi';
import type { Ref } from '../../lib/inventoryApi';

const UOMS = ['Nos', 'Set', 'Kg', 'Meter', 'Box', 'Litre', 'Pair', 'Sheet', 'Roll'];
const ITEM_TYPES = ['Finished Good', 'Semi-Finished', 'Raw Material', 'Consumable', 'Spare Part', 'Packing Material'];
const CODE_OK = /^[A-Z0-9/_-]{2,30}$/;

export function QuickAddPart({ initialPartNo = '', onClose, onCreated }: { initialPartNo?: string; onClose: () => void; onCreated: (part: Ref) => void }) {
  const [partNo, setPartNo] = useState(initialPartNo);
  const [description, setDescription] = useState('');
  const [uom, setUom] = useState('Nos');
  const [hsn, setHsn] = useState('');
  const [itemType, setItemType] = useState('Finished Good');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function save(): Promise<void> {
    setError('');
    const no = partNo.trim();
    if (!no) return setError('Enter the Part No.');
    if (description.trim().length < 2) return setError('Enter the part description.');
    if (!/^(\d{4}|\d{6}|\d{8})$/.test(hsn.trim())) return setError('HSN / SAC must be 4, 6 or 8 digits.');
    const code = no.toUpperCase();
    setBusy(true);
    try {
      const row = await createRecord('inv-items', {
        ...(CODE_OK.test(code) ? { itemCode: code } : {}),
        partNumber: no,
        itemName: description.trim(),
        itemType,
        baseUom: uom,
        hsnSac: hsn.trim(),
      });
      onCreated({ id: row.id, code: row.code, name: String(row.data.itemName ?? description.trim()), uom, hsnSac: hsn.trim() });
    } catch (err) {
      const ui = toUiError(err);
      setError(Object.values(ui.fields).join(' ') || ui.message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Add New Part"
      sub="Saved in the Item / SKU Master and selected on this RFQ line."
      size="sm"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn primary" disabled={busy} onClick={() => void save()}>
            {busy ? 'Saving…' : 'Save Part'}
          </button>
        </>
      }
    >
      {error ? <ErrorMessage>{error}</ErrorMessage> : null}
      <div className="field">
        <label htmlFor="qap-no">Part No. *</label>
        <input id="qap-no" value={partNo} maxLength={60} onChange={(e) => setPartNo(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="qap-desc">Part Description *</label>
        <input id="qap-desc" value={description} maxLength={150} onChange={(e) => setDescription(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="qap-uom">Unit / UOM *</label>
        <select id="qap-uom" value={uom} onChange={(e) => setUom(e.target.value)}>
          {UOMS.map((u) => (
            <option key={u}>{u}</option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="qap-hsn">HSN / SAC *</label>
        <input id="qap-hsn" inputMode="numeric" value={hsn} maxLength={8} placeholder="4, 6 or 8 digits" onChange={(e) => setHsn(e.target.value.replace(/\D/g, ''))} />
      </div>
      <div className="field">
        <label htmlFor="qap-type">Item Type</label>
        <select id="qap-type" value={itemType} onChange={(e) => setItemType(e.target.value)}>
          {ITEM_TYPES.map((u) => (
            <option key={u}>{u}</option>
          ))}
        </select>
      </div>
    </Modal>
  );
}

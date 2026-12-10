// Turns a server refusal into words a user can act on: which box is wrong and what to do about it.
// Used once, in api.ts, so every screen that shows `err.message` gets the readable text.

const WORDS: Record<string, string> = {
  qty: 'Quantity', uom: 'Unit', uomId: 'Unit', hsn: 'HSN', hsnSac: 'HSN / SAC', gst: 'GST', gstin: 'GSTIN', pan: 'PAN',
  gstPct: 'GST %', pct: '%', po: 'PO', poNo: 'PO number', bom: 'BOM', dob: 'Date of birth', ifsc: 'IFSC', msme: 'MSME',
};

function words(part: string): string {
  const known = WORDS[part];
  if (known) return known;
  const bare = part.replace(/(?<=[a-z])(Id|Ids)$/, '');
  if (WORDS[bare]) return WORDS[bare]!;
  const text = bare
    .replace(/_/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(' ')
    .map((w) => WORDS[w.toLowerCase()] ?? w.toLowerCase())
    .join(' ')
    .trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : part;
}

/** "lines.0.qty" -> "Row 1, Quantity"; "customerId" -> "Customer". Empty for the whole-form key "_". */
export function fieldLabel(key: string): string {
  if (key === '_') return '';
  const out: string[] = [];
  let row = '';
  for (const part of key.split('.')) {
    if (/^\d+$/.test(part)) {
      row = `Row ${Number(part) + 1}`;
      out.length = 0; // "lines.0.qty": the row number says more than the word "lines"
    } else out.push(words(part));
  }
  return [row, out.join(' ')].filter(Boolean).join(', ');
}

const GENERIC_VALIDATION = 'Please fix the highlighted fields.';
const SHOWN = 4;

export function describeError(status: number, code: string, message: string, fields: Record<string, string>, requestId?: string): string {
  if (status >= 500 && (code === 'INTERNAL' || code.startsWith('HTTP_'))) {
    const ref = requestId ? ` If it happens again, send this reference to support: ${requestId.slice(0, 8)}.` : '';
    return code === 'INTERNAL'
      ? `Something went wrong. This is a problem on our side, not with what you typed. Please try again.${ref}`
      : 'The server is not responding right now. Please wait a minute and try again.';
  }
  if (status === 413 && code.startsWith('HTTP_')) return 'The file is too large to upload. Please choose a smaller file.';
  if (status === 403 && code === 'FORBIDDEN' && message === 'You do not have permission to do this.') {
    return `${message} Ask your administrator if you need this access.`;
  }
  const entries = Object.entries(fields);
  if (code === 'VALIDATION_ERROR' && message === GENERIC_VALIDATION && entries.length > 0) {
    const list = entries.slice(0, SHOWN).map(([k, m]) => {
      const label = fieldLabel(k);
      return label ? `${label}: ${m}` : m;
    });
    const more = entries.length > SHOWN ? ` (and ${entries.length - SHOWN} more)` : '';
    return `Please correct the following. ${list.map((t) => (/[.!?]$/.test(t) ? t : `${t}.`)).join(' ')}${more}`;
  }
  return message;
}

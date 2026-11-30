// The branch an invoice is billed from, as its seller address will print, with what Unit Master still lacks for it.
import { Link } from 'react-router-dom';

export interface Branch {
  code: string;
  name: string;
  address: string[];
  gstin: string;
  /** "street address", "pincode" ... not yet filled in Unit Master */
  missing: string[];
}

export function BillingBranch({ branch }: { branch: Branch | null | undefined }) {
  if (!branch) return null;
  return (
    <div className="card x-p-10px-14px" role="group" aria-label="Billing branch">
      <b>
        Billed from: {branch.name} ({branch.code})
      </b>
      <div className="v8-sub">{branch.address.join(', ') || 'No address'}</div>
      <div className="v8-sub">GSTIN: {branch.gstin || 'not set'}</div>
      {branch.missing.length > 0 ? (
        <div className="msg error show static" role="alert">
          {branch.name} has no {branch.missing.join(', ')} in Unit Master. A blank address line is left out of the invoice; a blank GSTIN takes the company&apos;s.{' '}
          <Link to="/m/admin-branches">Open Unit Master</Link> and press Edit, or ask the administrator.
        </div>
      ) : null}
    </div>
  );
}

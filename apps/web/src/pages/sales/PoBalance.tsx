// Client PO balance of one sales order: delivery, billing and payment still pending (100 % falls to 0 %), and every
// posted entry against the order with the balance after it. Data: GET /sales/orders/:id/po-balance.
import { getJson } from '../../lib/scmApi';
import { useLoad } from '../../lib/useLoad';
import { dmy, ErrorBox, inrExact } from '../finance/shared';

interface Entry {
  date: string;
  kind: string;
  number: string;
  amount: number;
  deliveryPending: number;
  billingPending: number;
  paymentPending: number;
}
interface Balance {
  clientPo: string | null;
  orderNo: string;
  orderValue: number;
  deliveryPending: number;
  billingPending: number;
  paymentPending: number;
  entries: Entry[];
}

const pct = (v: number): string => `${v}%`;

export function PoBalance({ orderId, version }: { orderId: string; version?: unknown }) {
  const load = useLoad(() => getJson<Balance>(`/sales/orders/${orderId}/po-balance`), [orderId, version]);
  const b = load.data;
  if (load.error) return <ErrorBox message={load.error} />;
  if (!b || !Array.isArray(b.entries)) return null;
  return (
    <section aria-label="Client PO balance">
      <h3>
        Client PO balance{b.clientPo ? ` · ${b.clientPo}` : ''}
      </h3>
      <dl className="kv">
        <div>
          <dt>Order value</dt>
          <dd>{inrExact(String(b.orderValue))}</dd>
        </div>
        <div>
          <dt>Delivery pending</dt>
          <dd>{pct(b.deliveryPending)}</dd>
        </div>
        <div>
          <dt>Billing pending</dt>
          <dd>{pct(b.billingPending)}</dd>
        </div>
        <div>
          <dt>Payment pending</dt>
          <dd>{pct(b.paymentPending)}</dd>
        </div>
      </dl>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Entry</th>
              <th>Number</th>
              <th className="num">Amount</th>
              <th className="num">Delivery pending</th>
              <th className="num">Billing pending</th>
              <th className="num">Payment pending</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>—</td>
              <td>Order</td>
              <td>{b.orderNo}</td>
              <td className="num">{inrExact(String(b.orderValue))}</td>
              <td className="num">100%</td>
              <td className="num">100%</td>
              <td className="num">100%</td>
            </tr>
            {b.entries.map((e, i) => (
              <tr key={`${e.kind}-${e.number}-${i}`}>
                <td>{dmy(e.date)}</td>
                <td>{e.kind}</td>
                <td>{e.number}</td>
                <td className="num">{inrExact(String(e.amount))}</td>
                <td className="num">{pct(e.deliveryPending)}</td>
                <td className="num">{pct(e.billingPending)}</td>
                <td className="num">{pct(e.paymentPending)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted">Only posted entries count. Delivery is measured on the goods value; billing and payment on the order total with tax.</p>
    </section>
  );
}

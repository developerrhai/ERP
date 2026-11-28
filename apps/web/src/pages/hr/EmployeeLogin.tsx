// "Which ERP login is this person?" Self-service leave, expense claims and payslips work only after this link.
import { useState } from 'react';
import { useToast } from '../../components/Toast';
import { toUiMessage } from '../../lib/errors';
import { getLoginOptions, setEmployeeLogin, type HrEmployee, type LoginOption } from '../../lib/hrApi';
import { ErrorBox } from '../finance/shared';

export function EmployeeLogin({ employee, onSaved }: { employee: HrEmployee; onSaved: (fresh: HrEmployee) => void }) {
  const toast = useToast();
  const [options, setOptions] = useState<LoginOption[] | null>(null);
  const [userId, setUserId] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function open() {
    setError('');
    try {
      setOptions(await getLoginOptions(employee.id));
      setUserId(employee.userId ?? '');
    } catch (e) {
      setError(toUiMessage(e));
    }
  }

  async function save() {
    setBusy(true);
    setError('');
    try {
      const fresh = await setEmployeeLogin(employee.id, userId || null);
      setOptions(null);
      toast(userId ? 'Login linked.' : 'Login removed.');
      onSaved(fresh);
    } catch (e) {
      setError(toUiMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="hr-vault">
      <div className="hr-vault-title">ERP Login</div>
      <div>
        <span className="v8-sub">Linked login:</span> {employee.loginName ?? 'None (self-service is off for this person)'}
      </div>
      <ErrorBox message={error} />
      {options === null ? (
        <button type="button" className="btn" onClick={() => void open()}>
          Change login
        </button>
      ) : (
        <>
          <select aria-label="ERP login of this employee" value={userId} onChange={(e) => setUserId(e.target.value)}>
            <option value="">No login</option>
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name} ({o.loginId}){o.department ? ` - ${o.department}` : ''}
              </option>
            ))}
          </select>
          <button type="button" className="btn primary" disabled={busy} onClick={() => void save()}>
            Save login
          </button>
          <button type="button" className="btn" onClick={() => setOptions(null)}>
            Cancel
          </button>
        </>
      )}
    </div>
  );
}

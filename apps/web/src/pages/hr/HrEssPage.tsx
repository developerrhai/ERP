// Employee Self-Service: my profile, my leave balances and applications, my attendance and the privacy notice.
import { ExtraCells, ExtraHead } from '../../components/ExtraColumns';
import { useCallback, useEffect, useState } from 'react';
import { useToast } from '../../components/Toast';
import { toUiMessage } from '../../lib/errors';
import {
  acceptPrivacyNotice,
  getEssDashboard,
  getMyAttendance,
  getMyLeave,
  getPrivacyNotice,
  type EssDay,
  type EssProfile,
  type PrivacyNotice,
} from '../../lib/hrApi';
import { dmy, Empty, ErrorBox, PageHead, Pill } from '../finance/shared';
import { STATUS_TONE, statusText } from './decision';

type MyLeave = Awaited<ReturnType<typeof getMyLeave>>;

export function HrEssPage() {
  const toast = useToast();
  const [profile, setProfile] = useState<EssProfile | null>(null);
  const [leave, setLeave] = useState<MyLeave | null>(null);
  const [days, setDays] = useState<EssDay[]>([]);
  const [notice, setNotice] = useState<PrivacyNotice | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setError('');
      const me = await getEssDashboard();
      setProfile(me);
      // the privacy notice is for every login, with or without an employee record
      setNotice(await getPrivacyNotice().catch(() => null));
      if (!me) return;
      const [l, d] = await Promise.all([getMyLeave(), getMyAttendance()]);
      setLeave(l);
      setDays(d ?? []);
    } catch (e) {
      setError(toUiMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function accept(id: string) {
    try {
      await acceptPrivacyNotice(id);
      toast('Privacy notice accepted.');
      await load();
    } catch (e) {
      setError(toUiMessage(e));
    }
  }

  return (
    <>
      <PageHead title="Employee Self-Service" sub="Your own profile, leave, attendance and privacy notice." />
      <ErrorBox message={error} />
      {loading ? <p className="v8-sub">Loading your details…</p> : null}

      {notice && !notice.accepted ? (
        <div className="card x-p-16px">
          <b>{notice.notice.title ?? 'Privacy notice'}</b>
          {notice.notice.summary ?? notice.notice.body ? <p>{notice.notice.summary ?? notice.notice.body}</p> : null}
          <button type="button" className="btn primary" onClick={() => void accept(notice.notice.id)}>
            I Acknowledge &amp; Accept
          </button>
        </div>
      ) : null}

      {!loading && !profile ? <p className="v8-sub">Your login is not linked to an employee record. Ask HR.</p> : null}

      {profile ? (
        <>
          <div className="card x-p-16px">
            <b>
              {profile.firstName} {profile.lastName}
            </b>
            <p className="v8-sub">
              {[profile.empCode, profile.designationName, profile.department, profile.unitName].filter(Boolean).join(' · ')}
            </p>
          </div>

          <div className="card table-wrap">
            <table aria-label="My leave balances">
              <thead>
                <tr>
                  <th scope="col">Leave type</th>
                  <th scope="col">Days left</th>
                </tr>
              </thead>
              <tbody>
                {(leave?.balances ?? []).map((b) => (
                  <tr key={b.leaveTypeId}>
                    <td>
                      {b.code} - {b.name}
                    </td>
                    <td>{Number(b.balance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="card table-wrap">
            <table aria-label="My leave applications">
              <thead>
                <tr>
                  <th scope="col">Type</th>
                  <th scope="col">From</th>
                  <th scope="col">To</th>
                  <th scope="col">Status</th>
                <ExtraHead />
                </tr>
              </thead>
              <tbody>
                {(leave?.applications ?? []).length === 0 ? (
                  <Empty cols={4}>You have not applied for leave.</Empty>
                ) : (
                  leave!.applications.map((a) => (
                    <tr key={a.id}>
                      <td>{a.leaveTypeCode}</td>
                      <td>{dmy(a.startDate)}</td>
                      <td>{dmy(a.endDate)}</td>
                      <td>
                        <Pill tone={STATUS_TONE[a.status]}>{statusText(a.status)}</Pill>
                        {a.decisionNote ? <div className="v8-sub">Reason: {a.decisionNote}</div> : null}
                      </td>
                      <ExtraCells id={a.id} />
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="card table-wrap">
            <table aria-label="My attendance this month">
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Hours</th>
                  <th scope="col">Status</th>
                <ExtraHead />
                </tr>
              </thead>
              <tbody>
                {days.length === 0 ? (
                  <Empty cols={3}>No attendance recorded this month.</Empty>
                ) : (
                  days.map((d) => (
                    <tr key={d.id}>
                      <td>{dmy(d.attendanceDate)}</td>
                      <td>{d.workedMinutes ? (d.workedMinutes / 60).toFixed(1) : '0'}</td>
                      <td>{d.status}</td>
                      <ExtraCells id={d.id} />
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </>
  );
}

// The card above a production register that opens the sheet kept on that page (job work, daily board or customer-challan
// rework) and downloads the client's four-sheet production workbook. Inside the V40 frame the page's older screen is kept
// hidden behind the register, so this is the way to reach those sheets.
import { useState, type ReactNode } from 'react';
import { DateField } from '../../ui/components';
import { todayIso } from '../finance/shared';
import { useFrame } from '../frame/V40TabFrame';
import { FileButton } from './Kit';

export function ProductionSheets({ open, canPrint, children }: { open: string; canPrint: boolean; children: ReactNode }) {
  const frame = useFrame();
  const [shown, setShown] = useState(false);
  const [date, setDate] = useState(todayIso());
  // without the frame the page shows all its own tabs; with it, the card sits on the first tab only
  if (!frame || frame.index !== 0) return null;
  return (
    <section className="card" aria-label="Production sheets" data-extra-section="">
      <div className="toolbar">
        <b>Production sheets</b>
        <button type="button" className="btn" aria-expanded={shown} onClick={() => setShown((v) => !v)}>
          {shown ? 'Close' : 'Open'} {open}
        </button>
        {canPrint ? (
          <>
            <label htmlFor="prod-board-date">Excel date (board planning day, outward month)</label>
            <div className="x-w-180px">
              <DateField id="prod-board-date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            {date ? (
              <FileButton
                path={`/export/production-sheets?date=${date}`}
                name="Production.xlsx"
                label="Download production Excel (4 sheets)"
              />
            ) : (
              <span className="hint">Choose a date to download the Excel.</span>
            )}
          </>
        ) : null}
      </div>
      {shown ? children : null}
    </section>
  );
}

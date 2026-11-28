// QmsInboundPort (PHASE-09 §5): the hook Phase 12 (QMS) plugs into. Until then it is a no-op, so a posted GRN
// only leaves its Quality-Inspection stock waiting for qcDecide (called by Phase 12 on usage decision).
import type { Db } from '../../core/db/prisma';
import type { Caller } from '../records/service';

/** A usage decision taken on the goods-receipt screen instead of on the inspection lot. */
export interface ReceiptDecision {
  grnLineId: string;
  acceptedQty: string;
  rejectedQty: string;
  rejectReason?: string | undefined;
}

export interface GrnPostedEvent {
  grnId: string;
  grnNo: string;
  unitId: string;
  lines: {
    grnLineId: string;
    itemId: string;
    baseQty: string;
    qcRequired: boolean;
    batchIds: string[];
  }[];
}
export interface QmsInboundPortImpl {
  onGrnPosted(tx: Db, e: GrnPostedEvent): Promise<void>;
  /** Wraps a receipt-screen decision so the line's inspection lot stays in step; must call `decide` once. */
  onReceiptDecision(tx: Db, caller: Caller, d: ReceiptDecision, decide: () => Promise<unknown>): Promise<void>;
}

const noop: QmsInboundPortImpl = {
  async onGrnPosted() {},
  async onReceiptDecision(_tx, _caller, _d, decide) {
    await decide();
  },
};
let impl: QmsInboundPortImpl = noop;
export const QmsInboundPort: QmsInboundPortImpl = {
  onGrnPosted: (tx, e) => impl.onGrnPosted(tx, e),
  onReceiptDecision: (tx, caller, d, decide) => impl.onReceiptDecision(tx, caller, d, decide),
};
/** Phase 12 registers its inspection-lot creator here. */
export function setQmsInboundPort(next: QmsInboundPortImpl | null): void {
  impl = next ?? noop;
}

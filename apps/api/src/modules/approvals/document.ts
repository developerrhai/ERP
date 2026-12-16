// QA 16-12: an approver reads the document before deciding. Seeing the approval request is the permission: whoever
// may open the request may read the record it is about, even without a right to that module's page.
import type { AuthContext, RequestMeta } from '../../core/auth/auth-context';
import type { RequestContext } from '../../core/context/resolve-context';
import { renderDocumentPdf } from '../../core/pdf/template';
import { invoiceFile, quotationFile } from '../docsmail/invoice';
import { buildPrintDto } from '../docsmail/print';
import { letterheadFor } from '../records/pdf';
import { approvalQueries } from './queries';

export async function approvalDocument(auth: AuthContext, ctx: RequestContext, meta: RequestMeta, requestId: string) {
  const request = await approvalQueries.get(auth, requestId);
  const caller = { auth, ctx, meta };
  const { dto } = await buildPrintDto(caller, request.docType, request.docId, { handedOver: true });
  return { request, dto };
}

export async function approvalDocumentPdf(auth: AuthContext, ctx: RequestContext, meta: RequestMeta, requestId: string): Promise<{ buffer: Buffer; name: string }> {
  const { request, dto } = await approvalDocument(auth, ctx, meta, requestId);
  const name = `${request.docCode.replace(/[^A-Za-z0-9]+/g, '-')}.pdf`;
  // a quotation and a sales invoice have their own designed layout
  if (request.docType === 'sales-quotations') return { buffer: (await quotationFile(request.docId, 'pdf', [])).buffer, name };
  if (request.docType === 'sales-invoices') return { buffer: (await invoiceFile(request.docId, 'pdf', 'DRAFT')).buffer, name };
  const { lh, logo } = await letterheadFor();
  return { buffer: await renderDocumentPdf(dto, lh, { logo }), name };
}

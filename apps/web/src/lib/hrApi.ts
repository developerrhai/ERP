// apps/web/src/lib/hrApi.ts
import { api, request } from './api';

export interface HrEmployee {
  id: string;
  empCode: string;
  firstName: string;
  middleName?: string | null;
  lastName: string;
  gender: string;
  dob: string;
  joiningDate: string;
  mobile: string;
  personalEmail?: string | null;
  officialEmail?: string | null;
  department?: string | null;
  designationId?: string | null;
  designationName?: string | null;
  unitId?: string | null;
  unitName?: string | null;
  status: string;
  biometricCode?: string | null;
  /** The ERP login of this person (null until HR links one). */
  userId?: string | null;
  loginName?: string | null;
  pan?: string | null;
  aadhaarLast4?: string | null;
  uan?: string | null;
  esicIp?: string | null;
  createdAt?: string;
}

export interface CreateHrEmployeeInput {
  firstName: string;
  lastName: string;
  gender: 'MALE' | 'FEMALE' | 'OTHER';
  dob: string;
  joiningDate: string;
  mobile: string;
  personalEmail?: string;
  pan?: string;
  aadhaar?: string;
  unitId: string;
  department: string;
}

export async function getHrEmployees(params: Record<string, string | number | undefined> = {}) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined) q.set(k, String(v));
  }
  const res = await request<HrEmployee[]>(`/hr/employees?${q.toString()}`);
  return { rows: res.data, total: (res.meta as { total?: number } | undefined)?.total ?? res.data.length };
}

export async function getHrEmployee(id: string) {
  return api<HrEmployee>(`/hr/employees/${encodeURIComponent(id)}`);
}

export async function createHrEmployee(data: CreateHrEmployeeInput) {
  return api<HrEmployee>('/hr/employees', {
    method: 'POST',
    body: data,
  });
}

export interface LoginOption {
  id: string;
  name: string;
  loginId: string;
  department?: string | null;
}

export async function getLoginOptions(employeeId: string) {
  return api<LoginOption[]>(`/hr/employees/login-options?employeeId=${encodeURIComponent(employeeId)}`);
}

/** Link (or unlink, with null) the ERP login of an employee: self-service needs it. */
export async function setEmployeeLogin(employeeId: string, userId: string | null) {
  return api<HrEmployee>(`/hr/employees/${encodeURIComponent(employeeId)}/login`, { method: 'PUT', body: { userId } });
}

export async function revealSensitiveEmployeeData(
  id: string,
  field: 'aadhaar' | 'bankAccount',
  purpose: string,
) {
  return api<{ value: string }>(`/hr/employees/${encodeURIComponent(id)}/reveal`, {
    method: 'POST',
    body: { field, purpose },
  });
}

export interface LeaveBalance {
  leaveTypeId: string;
  code: string;
  name: string;
  balance: string | number;
}

export interface LeaveType {
  id: string;
  code: string;
  name: string;
}

export type HrDecisionStatus = 'DRAFT' | 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'CANCELLED' | 'PAID';

export interface LeaveApplication {
  id: string;
  employeeId: string;
  employeeName: string;
  empCode: string;
  employeeUserId: string | null;
  createdById: string | null;
  leaveTypeCode: string;
  leaveTypeName: string;
  startDate: string;
  endDate: string;
  days: string;
  reason: string;
  status: HrDecisionStatus;
  decisionNote: string | null;
  decidedBy: string | null;
}

/** What the server says about the caller next to a leave or claim list. */
export interface DecisionMeta {
  canApprove: boolean;
  myEmployeeId: string | null;
}

export async function getLeaveBalances(employeeId: string) {
  const res = await request<LeaveBalance[]>(`/hr/leave/balances?employeeId=${encodeURIComponent(employeeId)}`);
  return res.data;
}

export async function getLeaveTypes() {
  return api<LeaveType[]>('/hr/leave/types');
}

export async function getLeaveApplications() {
  const res = await request<LeaveApplication[]>('/hr/leave/applications');
  return { rows: res.data ?? [], meta: (res.meta ?? { canApprove: false, myEmployeeId: null }) as unknown as DecisionMeta };
}

export async function applyLeave(data: {
  employeeId: string;
  leaveTypeId: string;
  startDate: string;
  endDate: string;
  halfDayFirst?: boolean;
  reason: string;
}) {
  return api<unknown>('/hr/leave/apply', { method: 'POST', body: data });
}

export async function approveLeave(id: string) {
  await request(`/hr/leave/applications/${encodeURIComponent(id)}/approve`, { method: 'POST', body: {} });
}

export async function rejectLeave(id: string, reason: string) {
  await request(`/hr/leave/applications/${encodeURIComponent(id)}/reject`, { method: 'POST', body: { reason } });
}

export async function getAttendanceDays(month: string, employeeId?: string) {
  let url = `/hr/attendance/days?month=${month}`;
  if (employeeId) url += `&employeeId=${employeeId}`;
  const res = await request<any>(url);
  return res.data;
}

export interface HrShift {
  id: string;
  code: string;
  name: string;
  /** HH:MM */
  startTime: string;
  /** HH:MM (the next morning for a night shift) */
  endTime: string;
  breakMinutes: number;
  isNight: boolean;
}

export async function getShifts(): Promise<HrShift[]> {
  const res = await request<HrShift[]>('/hr/shifts');
  return res.data ?? [];
}

export interface ExpenseCategory {
  id: string;
  name: string;
  receiptRequiredAbove?: string | number | null;
}

export interface ExpenseClaim {
  id: string;
  claimNo: string;
  employeeId: string;
  employeeName: string;
  empCode: string;
  employeeUserId: string | null;
  createdById: string | null;
  claimDate: string;
  title: string;
  totalAmount: string;
  approvedAmount: string;
  status: HrDecisionStatus;
  decisionNote: string | null;
  decidedBy: string | null;
}

export async function getExpenseCategories() {
  return api<ExpenseCategory[]>('/hr/expenses/categories');
}

export async function getExpenseClaims() {
  const res = await request<ExpenseClaim[]>('/hr/expenses/claims');
  return { rows: res.data ?? [], meta: (res.meta ?? { canApprove: false, myEmployeeId: null }) as unknown as DecisionMeta };
}

export async function createExpenseClaim(data: {
  employeeId: string;
  unitId: string;
  claimDate: string;
  title: string;
  lines: Array<{ categoryId: string; expenseDate: string; amount: number; description: string }>;
}) {
  return api<{ id: string }>('/hr/expenses/claims', { method: 'POST', body: data });
}

export async function submitExpenseClaim(id: string) {
  await request(`/hr/expenses/claims/${encodeURIComponent(id)}/submit`, { method: 'POST', body: {} });
}

export async function approveExpenseClaim(id: string) {
  await request(`/hr/expenses/claims/${encodeURIComponent(id)}/approve`, { method: 'POST', body: {} });
}

export async function rejectExpenseClaim(id: string, reason: string) {
  await request(`/hr/expenses/claims/${encodeURIComponent(id)}/reject`, { method: 'POST', body: { reason } });
}

export interface EssProfile {
  id: string;
  empCode: string;
  firstName: string;
  lastName: string;
  department?: string | null;
  designationName?: string | null;
  unitName?: string | null;
}

export interface EssDay {
  id: string;
  attendanceDate: string;
  workedMinutes: number | null;
  status: string;
}

export interface PrivacyNotice {
  notice: { id: string; title?: string; version?: string; summary?: string; body?: string };
  accepted: boolean;
}

/** null when the login has no employee record. */
export async function getEssDashboard() {
  const res = await request<EssProfile | null>('/hr/ess/me');
  return res.data ?? null;
}

export async function getMyAttendance() {
  return api<EssDay[]>('/hr/ess/attendance');
}

export async function getMyLeave() {
  return api<{ balances: LeaveBalance[]; applications: Array<Pick<LeaveApplication, 'id' | 'leaveTypeCode' | 'startDate' | 'endDate' | 'status' | 'decisionNote'>> }>('/hr/ess/leave');
}

export async function getPrivacyNotice() {
  return api<PrivacyNotice>('/hr/ess/privacy-notice');
}

export async function acceptPrivacyNotice(noticeId: string) {
  await request('/hr/ess/privacy-notice/accept', { method: 'POST', body: { noticeId } });
}

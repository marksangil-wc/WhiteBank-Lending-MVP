export type Role = 'LOAN_OFFICER' | 'BRANCH_OFFICER' | 'APPROVER' | 'LOAN_OPERATIONS' | 'COMPLIANCE' | 'CREDIT_RISK' | 'COLLECTOR';
export interface SessionUser { id: string; name: string; email: string; role: Role; authorityLimitCentavos: string | null }

export function getUser(): SessionUser | null {
  try { const raw = localStorage.getItem('wb_user'); return raw ? JSON.parse(raw) : null; } catch { return null; }
}
export function signOut() {
  try { localStorage.removeItem('wb_token'); localStorage.removeItem('wb_user'); localStorage.removeItem('wb_super'); } catch { /* storage unavailable */ }
}
export const ROLE_LABEL: Record<Role, string> = { LOAN_OFFICER: 'Loan officer', APPROVER: 'Approver', LOAN_OPERATIONS: 'Loan operations', COMPLIANCE: 'Compliance (read-only)', BRANCH_OFFICER: 'Branch officer', CREDIT_RISK: 'Credit risk', COLLECTOR: 'Collections' };

/**
 * One idempotency key per case + action, kept until the action succeeds,
 * so a retry after a failure or timeout reuses the same key.
 */
export function idempotencyKey(caseId: string, action: string): string {
  const k = `wb_idem_${action}_${caseId}`;
  try {
    const existing = sessionStorage.getItem(k);
    if (existing) return existing;
    const fresh = crypto.randomUUID();
    sessionStorage.setItem(k, fresh);
    return fresh;
  } catch { return crypto.randomUUID(); }
}
export function clearIdempotencyKey(caseId: string, action: string) {
  try { sessionStorage.removeItem(`wb_idem_${action}_${caseId}`); } catch { /* storage unavailable */ }
}

/** Central API service layer: one function per backend route, typed end to end. */
import { api, publicApi } from './aws';
import type * as T from './types';

const qs = (o: Record<string, string | undefined>) => {
  const s = new URLSearchParams(Object.entries(o).filter(([, v]) => v) as [string, string][]).toString();
  return s ? `?${s}` : '';
};
type Items<X> = { items: X[] };

export const Api = {
  // Public
  marketplace: (f: { category?: string; q?: string; city?: string; cursor?: string }) => publicApi<{ items: T.DonationCard[]; cursor?: string }>(`/donations${qs(f)}`),
  impact: () => publicApi<T.Impact>('/impact'),

  // Account
  me: () => api<T.Me>('/me'),
  saveMe: (b: { displayName: string; city: string; phone?: string; role?: T.Role }) => api<{ profile: T.Profile }>('/me', b, 'PUT'),
  myVerification: () => api<{ role: T.Role; status: T.Verification; record: null | { status: string; submittedAt: string; decidedAt?: string; note?: string; details: Record<string, unknown>; documentCount: number; aiLevel?: string } }>('/verification'),
  submitVerification: (b: Record<string, unknown>) => api<{ status: string; autoApproved: boolean; ai: { level: string } }>('/verification', b),

  // Donations
  recognize: (imageKey: string) => api<T.AiSuggestion>('/ai/recognize-clothing', { imageKey }),
  createDonation: (b: Record<string, unknown>) => api<{ id: string; status: string; review: { reasons: string[] } }>('/donations', b),
  myDonations: () => api<Items<T.OwnDonation>>('/donations/mine'),
  cancelDonation: (id: string) => api<{ status: string }>(`/donations/${id}/cancel`, {}),

  // Requests
  createRequest: (b: Record<string, unknown>) => api<T.RequestItem>('/requests', b),
  myRequests: () => api<Items<T.RequestItem>>('/requests/mine'),
  respondToRequest: (id: string, b: Record<string, unknown>) => api<T.RequestItem>(`/requests/${id}/respond`, b),
  cancelRequest: (id: string) => api<{ status: string }>(`/requests/${id}/cancel`, {}),

  // Allocations & delivery
  myAllocations: () => api<Items<T.Allocation>>('/allocations/mine'),
  setStatus: (id: string, status: string, note?: string) => api(`/allocations/${id}/status`, { status, note }),
  confirm: (id: string, code: string) => api(`/allocations/${id}/confirm`, { code }),
  problem: (id: string, type: string, note: string) => api(`/allocations/${id}/problem`, { type, note }),
  cancelAllocation: (id: string, reason: string) => api(`/allocations/${id}/cancel`, { reason }),
  rate: (id: string, target: string, score: number, comment?: string) => api(`/allocations/${id}/rating`, { target, score, comment }),
  thank: (id: string, message: string) => api(`/allocations/${id}/thank-you`, { message }),
  jobs: (city?: string) => api<Items<T.Job>>(`/jobs${qs({ city })}`),
  acceptJob: (id: string) => api(`/jobs/${id}/accept`, {}),
  releaseJob: (id: string, reason: string) => api(`/jobs/${id}/release`, { reason }),

  // Feedback & notifications
  myRatings: () => api<Items<T.Rating>>('/ratings/mine'),
  myNotes: () => api<Items<T.Note>>('/notes/mine'),
  report: (b: { targetType: string; targetId: string; reason: string; against?: string }) => api('/reports', b),
  notifications: () => api<{ items: T.Notification[]; unread: number }>('/notifications'),
  markRead: (ids?: string[]) => api('/notifications/read', { ids }),

  // Admin
  overview: () => api<T.Overview>('/admin/overview'),
  pendingDonations: () => api<Items<T.AdminDonation>>('/admin/pending-donations'),
  reviewDonation: (id: string, approve: boolean, note?: string) => api(`/donations/${id}/approve`, { approve, note }),
  verifications: (status = 'PENDING') => api<Items<T.VerificationQueueItem>>(`/admin/verifications${qs({ status })}`),
  decideVerification: (userId: string, decision: string, note?: string) => api(`/admin/verifications/${userId}/decision`, { decision, note }),
  adminRequests: (status = 'PENDING_REVIEW') => api<Items<T.AdminRequest>>(`/admin/requests${qs({ status })}`),
  decideRequest: (id: string, decision: string, note?: string) => api(`/admin/requests/${id}/decision`, { decision, note }),
  reports: () => api<Items<T.Report>>('/admin/reports'),
  resolveReport: (id: string, action: string, note: string) => api('/admin/reports/resolve', { id, action, note }),
  issues: () => api<Items<T.Issue>>('/admin/issues'),
  resolveIssue: (id: string, action: string, note: string) => api(`/admin/allocations/${id}/resolve`, { action, note }),
  adminCancelAllocation: (id: string, reason: string) => api(`/admin/allocations/${id}/cancel`, { reason }),
  manualAllocate: (b: { donationId: string; requestId: string; quantity: number; reason: string }) => api('/admin/allocations', b),
  allocationBoard: () => api<{ donations: { id: string; name: string; category: string; size: string; city: string; available: number }[]; requests: (Pick<T.RequestItem, 'id' | 'category' | 'size' | 'city' | 'remaining' | 'urgency' | 'createdAt' | 'lastDecision'> & { requesterRole: T.Role })[] }>('/admin/allocation-board'),
  allocationHistory: () => api<{ allocation: T.AuditEntry[]; admin: T.AuditEntry[] }>('/admin/allocation-history'),
  users: (cursor?: string) => api<{ items: T.AdminUser[]; cursor?: string }>(`/admin/users${qs({ cursor })}`),
  moderateUser: (id: string, action: string, note: string) => api(`/admin/users/${id}/moderate`, { action, note }),
};

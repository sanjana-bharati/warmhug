/**
 * WarmHug API — single Lambda behind API Gateway (HTTP API). Routes keep the original
 * WarmConnect names where they existed. Every handler enforces its own authorization.
 */
import { makeCtx, type Ctx } from './context.ts';
import { HttpError, json } from './http.ts';
import { getMe, saveMe } from './profiles.ts';
import { presign } from './uploads.ts';
import { recognizeClothing } from './ai.ts';
import { myVerification, submitVerification, adminListVerifications, adminDecideVerification } from './verification.ts';
import { createDonation, listDonations, myDonations, adminPendingDonations, reviewDonation, cancelDonation } from './donations.ts';
import { createRequest, myRequests, respondToRequest, cancelRequest, adminListRequests, adminDecideRequest } from './requests.ts';
import { myAllocations, updateStatus, confirmHandover, reportProblem, cancelAllocation, openJobs, acceptJob, releaseJob, resolveIssue, adminIssues } from './delivery.ts';
import { rate, myRatings, sendThankYou, myNotes, createReport, adminReports, resolveReport } from './feedback.ts';
import { listNotifications, markRead } from './notify.ts';
import { impact } from './stats.ts';
import { overview, listUsers, moderateUser, allocationHistory, manualAllocate, adminCancelAllocation, allocationBoard } from './admin.ts';
import { isConflict } from './store.ts';

type Route = (ctx: Ctx, body: any, id: string, event: any) => Promise<unknown>;

export const routes: Record<string, Route> = {
  // Public
  'GET /donations': (_c, _b, _i, e) => listDonations(e),
  'GET /impact': () => impact(),
  // Account
  'GET /me': c => getMe(c),
  'PUT /me': (c, b) => saveMe(c, b),
  'GET /verification': c => myVerification(c),
  'POST /verification': (c, b) => submitVerification(c, b),
  // Uploads and AI (original routes)
  'POST /uploads/presigned-url': (c, b) => presign(c, b),
  'POST /ai/recognize-clothing': (c, b) => recognizeClothing(c, b),
  // Donations
  'POST /donations': (c, b) => createDonation(c, b),
  'GET /donations/mine': c => myDonations(c),
  'POST /donations/{id}/cancel': (c, _b, id) => cancelDonation(c, id),
  // Requests
  'POST /requests': (c, b) => createRequest(c, b),
  'GET /requests/mine': c => myRequests(c),
  'POST /requests/{id}/respond': (c, b, id) => respondToRequest(c, id, b),
  'POST /requests/{id}/cancel': (c, _b, id) => cancelRequest(c, id),
  // Allocations and delivery
  'GET /allocations/mine': c => myAllocations(c),
  'POST /allocations/{id}/status': (c, b, id) => updateStatus(c, id, b),
  'POST /allocations/{id}/confirm': (c, b, id) => confirmHandover(c, id, b),
  'POST /allocations/{id}/problem': (c, b, id) => reportProblem(c, id, b),
  'POST /allocations/{id}/cancel': (c, b, id) => cancelAllocation(c, id, b),
  'POST /allocations/{id}/rating': (c, b, id) => rate(c, id, b),
  'POST /allocations/{id}/thank-you': (c, b, id) => sendThankYou(c, id, b),
  'GET /jobs': (c, _b, _i, e) => openJobs(c, e),
  'POST /jobs/{id}/accept': (c, _b, id) => acceptJob(c, id),
  'POST /jobs/{id}/release': (c, b, id) => releaseJob(c, id, b),
  // Feedback
  'GET /ratings/mine': c => myRatings(c),
  'GET /notes/mine': c => myNotes(c),
  'POST /reports': (c, b) => createReport(c, b),
  'GET /notifications': async c => { if (!c.userId) throw new HttpError(401, 'Please sign in'); return listNotifications(c.userId); },
  'POST /notifications/read': async (c, b) => { if (!c.userId) throw new HttpError(401, 'Please sign in'); return markRead(c.userId, b.ids); },
  // Admin (original two routes kept)
  'GET /admin/pending-donations': c => adminPendingDonations(c),
  'POST /donations/{id}/approve': (c, b, id) => reviewDonation(c, id, b),
  'GET /admin/overview': c => overview(c),
  'GET /admin/verifications': (c, _b, _i, e) => adminListVerifications(c, e.queryStringParameters?.status),
  'POST /admin/verifications/{id}/decision': (c, b, id) => adminDecideVerification(c, id, b),
  'GET /admin/requests': (c, _b, _i, e) => adminListRequests(c, e.queryStringParameters?.status),
  'POST /admin/requests/{id}/decision': (c, b, id) => adminDecideRequest(c, id, b),
  'GET /admin/reports': c => adminReports(c),
  'POST /admin/reports/resolve': (c, b) => resolveReport(c, b),
  'GET /admin/issues': c => adminIssues(c),
  'POST /admin/allocations/{id}/resolve': (c, b, id) => resolveIssue(c, id, b),
  'POST /admin/allocations/{id}/cancel': (c, b, id) => adminCancelAllocation(c, id, b),
  'POST /admin/allocations': (c, b) => manualAllocate(c, b),
  'GET /admin/allocation-board': c => allocationBoard(c),
  'GET /admin/allocation-history': c => allocationHistory(c),
  'GET /admin/users': (c, _b, _i, e) => listUsers(c, e),
  'POST /admin/users/{id}/moderate': (c, b, id) => moderateUser(c, id, b),
};

export async function handler(event: any) {
  try {
    const route = routes[event.routeKey];
    if (!route) throw new HttpError(404, 'Not found');
    const body = event.body ? JSON.parse(event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString() : event.body) : {};
    if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new HttpError(400, 'Invalid request body');
    const id = decodeURIComponent(event.pathParameters?.id ?? '');
    if (id && !/^[A-Za-z0-9_-]{1,80}$/.test(id)) throw new HttpError(400, 'Invalid id');
    return json(200, await route(makeCtx(event), body, id, event));
  } catch (e: any) {
    const conflict = isConflict(e);
    const status = e instanceof HttpError ? e.status : e instanceof SyntaxError ? 400 : conflict ? 409 : 500;
    if (status === 500) console.error(e);
    return json(status, { error: status === 500 ? 'Something went wrong' : conflict ? 'This item just changed. Refresh and try again.' : e.message });
  }
}

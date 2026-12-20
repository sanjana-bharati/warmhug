# WarmHug API

Base URL: the `ApiUrl` stack output. All routes except the two public ones need the Cognito **ID token** in the `Authorization` header (no `Bearer` prefix). JSON in and out. Errors are `{ "error": "message" }` with an HTTP status:

| Status | Meaning |
|---|---|
| 400 | Invalid input (message says which field) |
| 401 | Not signed in |
| 403 | Signed in but not allowed (wrong role, not verified, suspended, not admin) |
| 404 | Not found or not yours (deliberately the same, so ids cannot be probed) |
| 409 | Conflict: state changed, duplicate, or a race was lost — refresh and retry |
| 423 | Handover code locked after too many wrong attempts |
| 428 | Profile not created yet (`PUT /me` first) |
| 502 | AI assistant unavailable (the user can continue manually) |

Path `{id}` values must match `[A-Za-z0-9_-]{1,80}`.

## Public

| Route | Notes |
|---|---|
| `GET /donations?category=&q=&city=&cursor=` | Live marketplace (available or partly allocated). Returns `{ items: DonationCard[], cursor? }`. Cards never include donor id, address or review notes. **Route kept from WarmConnect; now public.** |
| `GET /impact` | Counters from real approvals and confirmed handovers: `itemsDonated, donationsListed, donationsCompleted, allocationsCompleted, essentialsDistributed, recipientsHelped, ngosSupported, volunteerDeliveries`. |

## Account and verification

| Route | Body | Who |
|---|---|---|
| `GET /me` | — | Any signed-in user. `{ profile \| null, isAdmin, email }` |
| `PUT /me` | `{ displayName, city, phone?, bio?, role? }` | Creates or edits own profile. `role` ∈ DONOR, NGO, INDIVIDUAL, VOLUNTEER. DONOR is active immediately; other roles start `NOT_SUBMITTED`. ADMIN can never be requested. Verified non-donors cannot change role. |
| `GET /verification` | — | Own verification status and record (no document URLs). |
| `POST /verification` | NGO: `organisationName, registrationNumber, contactPerson, website?, address, about`; VOLUNTEER: `fullName, idType, idLast4, city, transport?, acknowledgedRules: true`; INDIVIDUAL: `fullName, city, circumstances, referral?`; all: `documentKeys` (1–3 keys from a `verification` upload) | Runs AI-assisted consistency check. NGO/volunteer: auto-approved only on high confidence with no issues; otherwise admin queue. Individuals: always admin queue. Returns `{ status, autoApproved, ai: { level } }`. |

## Uploads and AI (routes kept from WarmConnect)

| Route | Body | Notes |
|---|---|---|
| `POST /uploads/presigned-url` | `{ contentType, purpose?: 'donation' \| 'verification' }` | Presigned S3 POST valid 5 min. Donation photos: JPEG/PNG/WebP ≤ 3.5 MB under `uploads/<user>/`. Verification: also PDF, ≤ 8 MB under `private/verification/<user>/`. Returns `{ key, url, fields, maxBytes }`. |
| `POST /ai/recognize-clothing` | `{ imageKey }` | Own image only. Returns `{ itemName, category, colour, features[], description, isWinterItem, confidence }`. Result is also stored server-side for the review policy. |

## Donations

| Route | Body | Who |
|---|---|---|
| `POST /donations` | `{ name, category, size, condition, quantity, city, description, imageKey, colour?, fulfilment?: 'DROPOFF' \| 'VOLUNTEER_PICKUP', pickupAddress?, availabilityNote? }` | Any user with a profile. **Route kept.** Status `PENDING` (review) or `AVAILABLE` for trusted donors passing the AI and spot-check policy. Reusing a photo → 409. Returns `{ id, status, review: { reasons[] } }`. |
| `GET /donations/mine` | — | Own donations with progress (`allocatedQty`, `completedQty`) and review reasons. |
| `POST /donations/{id}/cancel` | — | Donor withdraws unallocated stock; allocated items continue. |

## Requests

| Route | Body | Who |
|---|---|---|
| `POST /requests` | `{ category, size, quantity, city, urgency: LOW\|MEDIUM\|HIGH, reason, receivingMethod: SELF_PICKUP\|DONOR_DROPOFF\|VOLUNTEER_DELIVERY, deliveryAddress? }` | Verified NGO (→ `OPEN`, matched immediately) or verified individual (→ `PENDING_REVIEW`). One active request per category+size; active-request and quantity caps are configurable. |
| `GET /requests/mine` | — | Includes `lastDecision` (rank, fairness breakdown, plain-language explanation). |
| `POST /requests/{id}/respond` | any request fields | Answer an admin's "needs more info"; returns to review. |
| `POST /requests/{id}/cancel` | — | Withdraws the unallocated remainder. |

## Allocations, delivery and jobs

| Route | Body | Who |
|---|---|---|
| `GET /allocations/mine` | — | Every allocation where you are donor, recipient or assigned volunteer, shaped for your role. Addresses/phones appear only for the people doing an active handover. `handoverCode` only for the handing party (donor, or volunteer in volunteer mode). |
| `POST /allocations/{id}/status` | `{ status: ACCEPTED \| HANDOVER_ARRANGED \| ON_THE_WAY, note? }` | ACCEPTED: donor (non-volunteer modes). HANDOVER_ARRANGED (note required): donor/recipient, or volunteer in volunteer mode. ON_THE_WAY: whoever travels (donor for drop-off, volunteer, recipient for self-pickup). |
| `POST /allocations/{id}/confirm` | `{ code }` | Recipient only. Completes the handover atomically and updates stock, stats and reputation. 5 wrong codes → 423 and an admin issue. |
| `POST /allocations/{id}/problem` | `{ type: NO_SHOW \| FAILED_HANDOVER \| OTHER, note }` | Any participant; pauses the delivery (`FAILED`) and opens an admin issue. |
| `POST /allocations/{id}/cancel` | `{ reason }` | Donor or recipient before the trip starts. Stock returns and is re-offered fairly (excluding the cancelled request). |
| `POST /allocations/{id}/rating` | `{ target: DONOR \| VOLUNTEER, score: 1–5, comment? }` | After completion. Recipient → donor/volunteer, donor → volunteer. Duplicates → 409. |
| `POST /allocations/{id}/thank-you` | `{ message }` | Recipient, once, after completion. Visible only to donor, recipient and admins handling a report. |
| `GET /jobs?city=` | — | Verified volunteers. Open jobs without addresses. |
| `POST /jobs/{id}/accept` | — | Conditional transaction: exactly one volunteer wins (others get 409). |
| `POST /jobs/{id}/release` | `{ reason }` | Assigned volunteer hands the job back to the board. |

## Feedback and notifications

| Route | Body |
|---|---|
| `GET /ratings/mine` | Ratings you received (hidden ones excluded). |
| `GET /notes/mine` | Thank-you notes you received or sent. |
| `POST /reports` | `{ targetType: DONATION \| NOTE \| ALLOCATION \| RATING, targetId, reason, against?: DONOR \| RECIPIENT \| VOLUNTEER }` (one report per person per target) |
| `GET /notifications` | `{ items, unread }` (latest 50) |
| `POST /notifications/read` | `{ ids? }` — omit ids to mark all read |

## Admin (Cognito `ADMIN` group)

| Route | Body / query |
|---|---|
| `GET /admin/overview` | Queue counts, live counts, impact |
| `GET /admin/pending-donations` | **Kept.** Pending donations with AI suggestion, review reasons and donor reputation |
| `POST /donations/{id}/approve` | **Kept.** `{ approve: boolean, note? }` — approval runs allocation |
| `GET /admin/verifications?status=` | Queue with AI result and 5-minute document links |
| `POST /admin/verifications/{userId}/decision` | `{ decision: APPROVE \| REJECT \| NEEDS_INFO, note }` (note required unless approving) |
| `GET /admin/requests?status=` | Default `PENDING_REVIEW` |
| `POST /admin/requests/{id}/decision` | `{ decision, note }` |
| `GET /admin/reports` / `POST /admin/reports/resolve` | `{ id, action: DISMISS \| RESOLVE \| HIDE_CONTENT \| DEMOTE \| SUSPEND, note }` |
| `GET /admin/issues` | Failed / locked deliveries |
| `POST /admin/allocations/{id}/resolve` | `{ action: REOPEN \| CANCEL \| CLOSE, note }` — REOPEN returns volunteer jobs to the board for reassignment |
| `POST /admin/allocations` | Override: `{ donationId, requestId, quantity, reason }` |
| `POST /admin/allocations/{id}/cancel` | Override: `{ reason }` |
| `GET /admin/allocation-board` | Live stock and open needs for overrides |
| `GET /admin/allocation-history` | Allocation decisions (with full ranking) and admin actions |
| `GET /admin/users?cursor=` / `POST /admin/users/{id}/moderate` | `{ action: SUSPEND \| UNSUSPEND \| DEMOTE \| RESTORE_TRUST, note }` |

## Removed

`POST /donations/{id}/claim` (first-come claiming by volunteers/NGOs) was removed because it conflicts with fair allocation and with volunteers being delivery coordinators. Old `CLAIM#` records are kept and folded into donation totals by the migration script.

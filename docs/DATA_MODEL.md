# WarmHug data model

One DynamoDB table (same table as WarmConnect), partition key `pk`, no sort key, two overloaded indexes:

- **gsi1** (`gsi1pk`, `gsi1sk`) — existing index: queues by status, per-party feeds.
- **gsi2** (`gsi2pk`, `gsi2sk`) — **new**: ownership and second-party feeds. CloudFormation adds it in place (one new GSI per update is allowed).
- **TTL** on `ttl` (only stored AI results use it).

| Entity | `pk` | gsi1 | gsi2 | Key fields |
|---|---|---|---|---|
| Profile | `USER#<sub>` | — | `USERS` / createdAt | role, verificationStatus, trustTier, trustLocked, suspended, ratingSum/Count, completedDonations, completedDeliveries, receiptsCompleted, recentReceipts[], openReports, phone (private) |
| Verification | `VERIFICATION#<sub>` | `VERIFICATION#<status>` / submittedAt | — | role, details, documentKeys (private S3), ai {level, confidence, issues, summary}, flag, history[] |
| Donation | `DONATION#<id>` | `DONATION#<partition>` / createdAt | `OWNER#<donor>` / `DONATION#<createdAt>` | status, quantity, available, allocatedQty, completedQty, imageKey, fulfilment, pickupAddress (private), aiSuggestion, review, allocationIds[], withdrawn |
| Image marker | `IMAGEUSE#<imageKey>` | — | — | Prevents one photo becoming two donations |
| AI result | `AIRESULT#<imageKey>` | — | — | Server-side recognition result (TTL 30 days) |
| Request | `REQUEST#<id>` | `REQUEST#<status>` / createdAt | `OWNER#<requester>` / `REQUEST#<createdAt>` | quantity, remaining, allocatedQty, completedQty, urgency, receivingMethod, deliveryAddress (private), lastDecision, adminNote |
| Allocation | `ALLOCATION#<id>` | `PARTY#<donor>` / `ALLOC#<at>` | `PARTY#<recipient>` / `ALLOC#<at>` | quantity, deliveryMode, handingParty, status, timeline[], fairness, matchScore, rank, reason, source, handoverCode, codeAttempts, volunteerId, ratedBy{}, thankYouSent, issue |
| Delivery job | `JOB#<allocationId>` | `JOBS#OPEN\|ASSIGNED\|CLOSED` / `<city>#<at>` | `PARTY#<volunteer>` / `JOB#<at>` | status, pickup/drop city, itemSummary (no addresses) |
| Rating | `RATING#<alloc>#<rater>#<target>` | `PARTY#<ratee>` / `RATING#<at>` | — | score, comment, hidden. Deterministic key = no duplicates |
| Thank-you note | `NOTE#<allocationId>` | `PARTY#<donor>` / `NOTE#<at>` | `PARTY#<recipient>` / `NOTE#<at>` | message, hidden |
| Notification | `NOTIF#<id>` | `NOTIFY#<user>` / at | — | title, body, link, read |
| Report | `REPORT#<type>#<target>#<reporter>` | `REPORT#OPEN\|RESOLVED\|DISMISSED` / at | — | targetUserId, reason, action, note |
| Delivery issue | `ISSUE#<allocationId>` | `ISSUE#OPEN\|RESOLVED` / at | — | type, note, resolution |
| Audit | `AUDIT#<id>` | `AUDIT#ALLOCATION\|ADMIN` / at | — | actor, action, details (full ranking for each allocation run) |
| Stats | `STATS#GLOBAL` | — | — | Atomic counters (`ADD`) |
| Legacy claim | `CLAIM#<id>` | `USER#<user>` / at | — | Untouched; read by the migration |

## Statuses

**Donation:** `PENDING` (= Pending Review; stored value kept from WarmConnect) → `AVAILABLE` → `PARTIALLY_ALLOCATED` → `FULLY_ALLOCATED` → `COMPLETED`; or `REJECTED` / `CANCELLED`. Draft lives in the browser (autosaved) until submitted. "Matched" and "Handover arranged" are tracked per allocation. Partially allocated donations stay in the `DONATION#AVAILABLE` index partition so the marketplace is a single query. Legacy `CLAIMED` is read as fully allocated.

**Request:** `PENDING_REVIEW` → `OPEN` → `PARTIALLY_ALLOCATED` → `FULLY_ALLOCATED` → `COMPLETED`; or `NEEDS_INFO`, `REJECTED`, `CANCELLED`.

**Allocation:** `MATCHED` → `ACCEPTED` → `HANDOVER_ARRANGED` → `ON_THE_WAY` → (`RECEIVED`) → `COMPLETED`; `FAILED` (paused for admin) and `CANCELLED`. `RECEIVED` and `COMPLETED` are written together when the recipient's code is accepted.

Transitions are validated in `backend/src/domain.ts`; donation/request status is always derived from quantities so it cannot drift.

## Concurrency guarantees

- **Allocation:** one `TransactWriteItems` updates the donation (condition: `available` and `allocatedQty` equal the values just read, status live), the request (condition: `remaining` and `allocatedQty` unchanged, status open), writes the allocation and, if needed, the job. A losing writer re-reads and re-plans. Tests inject a competing write mid-transaction and verify nothing is oversold.
- **Job acceptance:** job `status = OPEN` and allocation `status = MATCHED` conditions in one transaction.
- **Completion and cancellation:** quantities move between `allocatedQty`, `completedQty` and `available` in one transaction conditioned on the values read.
- **Duplicates:** ratings, notes, reports and photo reuse use deterministic keys with `attribute_not_exists(pk)`.

## Fairness score (deterministic, configurable)

| Component | Default |
|---|---|
| Urgency | HIGH 40, MEDIUM 25, LOW 10 |
| Quantity fit | up to 20 × min(available / remaining, 1) |
| Waiting time | up to 25, full at 14 days |
| Same city | +10 (cross-city allocation is off by default) |
| Recent receipts | −5 per completed receipt in the last 30 days, capped at −15 |
| Tie-breakers | earliest request, then id |

Compatibility first uses the original WarmConnect `score()` (category, size with aliases and free sizes, stock > 0). Every run records the full ranking in the audit log and on each considered request (`lastDecision`).

## Trust tiers

`NEW` → `VERIFIED` (verified and ≥ 1 completed handover) → `TRUSTED` (≥ 5 completed, ≥ 3 ratings, average ≥ 4.3, no open reports, not admin-capped). Trusted donors skip routine review only when the stored AI result is high-confidence, no reports are open and the random spot-check (10%) does not select them. Thresholds are in `backend/src/config.ts` and environment variables.

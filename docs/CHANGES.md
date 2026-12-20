# WarmConnect → WarmHug: change report

## Audit of what was delivered

Two archives were supplied. `warmconnect-app.zip` contained the newer backend (signed image URLs and `GET /admin/pending-donations`, which the old frontend already called). `warmconnect-backend.zip` was an older copy missing that route. The app archive was used as the base, and the older copy was not used.

| Area | Before |
|---|---|
| Worked | Cognito sign-up/verify/sign-in/session; presigned S3 upload; Bedrock recognition; create → admin approve/reject (conditional write); listing with signed URLs; `score()` matching with tests |
| Broken or conflicting | `claim` let volunteers/NGOs grab stock first-come-first-served; roles existed only as Cognito groups with no way to assign them except via the CLI; frontend treated volunteers as claimers; categories missing hoodies, thermals, gloves and scarves; recognition result trusted from the browser |
| Missing | Profiles, verification, requests, fair allocation, delivery jobs, handover codes, ratings, trust, notes, notifications, reports, impact, dashboards, admin tooling, redesign |

## Bugs and risks fixed

1. **First-come claiming** replaced by deterministic fair allocation; the claim route was removed.
2. **Overselling under concurrency:** the old claim checked one condition; allocations now condition on both available and allocated quantities and on request need, inside one transaction, with retry. Verified by injected-race and parallel-run tests.
3. **Self-assigned roles:** authorization now comes from a server-side profile and verification status; ADMIN only from the Cognito group.
4. **Trusting AI confidence from the client:** recognition results are stored server-side and the review policy reads those.
5. **Photo reuse** could create duplicate donations: a unique image marker now prevents it.
6. **Private data in listings:** marketplace cards use an allow-list (no donor id, address or review data).
7. **Upload failures were silent:** donations and verifications now check that the S3 object exists.
8. **Overly broad IAM** (`S3CrudPolicy`) narrowed to Get/Put/List; Cognito permission scoped to the pool.
9. **Request body edge cases:** base64 bodies, non-object JSON and malformed path ids now return 400 instead of 500.
10. **Size matching** treated "M" and "medium" or "Free size" as mismatches; aliases and size-agnostic categories are now handled, and the original scoring weights are unchanged.

## Files modified

`README.md`, `.gitignore`, `backend/package.json` (+ lockfile: Cognito SDK, scripts), `backend/tsconfig.json`, `backend/src/handler.ts` (now the router), `backend/src/matching.ts` (original `score`/`rank` kept and extended with fairness), `frontend/index.html`, `frontend/package.json`, `frontend/src/aws.ts` (Cognito flow kept; added reset, resend, upload progress, public calls), `frontend/src/index.css`, `frontend/src/main.tsx`, `infrastructure/template.yaml`.

Removed: `frontend/src/pages.tsx` (replaced by `src/pages/*`).

## New files

- **Backend:** `src/{admin,ai,allocation,audit,config,context,delivery,deps,domain,donations,feedback,http,notify,profiles,requests,stats,store,trust,uploads,verification}.ts`, `scripts/migrate.ts`, `test/{fakeDynamo,harness}.ts`, `test/{scenarios,allocation}.test.ts`
- **Frontend:** `src/{App,api,types,ui,hooks,decor,icons}.tsx?`, `src/components/AllocationCard.tsx`, `src/pages/{Marketplace,Auth,roles,Onboarding,Verification,Donate,RequestNew,Dashboard,Admin,Notifications,Account}.tsx`, `public/favicon.svg`, `.env.example`
- **Docs and tools:** `docs/{API,DATA_MODEL,CHANGES}.md`, `tools/local-e2e/{server.ts,e2e.py,img/*}`

## New functionality

Five roles with verified status; AI-assisted verification with confidence bands and an admin queue; donor review policy with trust tiers and spot-checks; requests with admin approval for individuals; fair, explained, transactional allocation that splits stock across requests; three delivery modes with a timeline, handover codes, lockout, failures, cancellation, volunteer job board, single acceptance, release and reassignment; ratings; private thank-you notes; reports and moderation; in-app notifications; impact counters from real records; full admin console with overrides and audit history; WarmHug redesign (Liquid Glass + winter design system, CSS snowfall with reduced-motion, low-power and user toggles, responsive layouts).

## Test results (run in this environment)

| Check | Result |
|---|---|
| Backend `npm test` | 16/16 pass (3 original matching tests + 13 new end-to-end) |
| Mutation check | Removing the donation stock conditions makes the race test fail, so the test is meaningful |
| Backend `tsc --noEmit` (strict, erasable-syntax-only) | Pass |
| Backend esbuild bundle | Builds and the bundled handler responds |
| Frontend `tsc --noEmit` + `vite build` | Pass |
| Browser E2E (Chrome, real handler, in-memory DB) | Pass: donor onboarding → upload → AI suggestions → review → submit → admin approve → NGO verification (AI medium → admin) → request from a marketplace card → donor accept/arrange → code → NGO confirm → rating → thank-you → volunteer accepts job → notes and notifications → admin allocation history and users. No console or page errors; no horizontal overflow at 390 px |

Not executed here (needs your AWS account): Cognito emails, real S3/Bedrock/Cognito-group calls, `sam deploy`, and the migration against your table.

## Known limitations

- Allocation runs synchronously in the request that triggers it; at large scale it should move to a queue or DynamoDB stream.
- "Nearby" means same city (there is no geocoding).
- Sponsor features were not built because none existed in the original code; the SPONSOR group is kept.
- Email/SMS notifications are not implemented.

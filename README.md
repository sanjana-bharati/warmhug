# WarmHug

**Share Warmth. Spread Hope.** A community winter-clothing platform connecting donors, verified NGOs, individuals in need, delivery volunteers and admins. Donated clothing is always free for recipients.

React + TypeScript (Vite, Tailwind 4) → API Gateway HTTP API (Cognito JWT) → one Lambda (Node 22) → DynamoDB, with private S3 for photos and documents and Amazon Bedrock for AI-assisted clothing recognition and document checks.
## Live Demo
[View Live App](https://warmhug.amplify.app/)

```
frontend/         React app (WarmHug UI)
backend/          Lambda source, tests, migration script
infrastructure/   SAM template (same stack as WarmConnect, extended)
docs/             API.md, DATA_MODEL.md, CHANGES.md
tools/local-e2e/  Browser test harness: real handler + in-memory DB (no AWS needed)
```

## 1. Prerequisites

Node.js 22+, AWS CLI v2 with credentials, AWS SAM CLI, and Bedrock access in your region to a vision-capable model (Anthropic Claude models on Bedrock support both the image and PDF inputs this app sends).

## 2. Deploy the backend (updates your existing stack in place)

```bash
cd backend
npm install
npm test            # 16 end-to-end tests against an in-memory DynamoDB
npm run check       # TypeScript
export PATH="$PWD/node_modules/.bin:$PATH"   # SAM's esbuild build uses the local esbuild

cd ../infrastructure
sam build
sam deploy          # reuses your saved samconfig.toml; use --guided on a fresh account
```

Parameters (all optional except the model on first deploy):

| Parameter | Default | Purpose |
|---|---|---|
| `BedrockModelId` | — | Vision-capable model or inference profile ID |
| `WebOrigin` | `http://localhost:5173` | **Set to your real site origin in production** (CORS for API and S3 uploads) |
| `SameCityOnly` | `true` | Auto-allocate only within the same city |
| `SpotCheckRate` | `0.1` | Share of trusted-donor donations still reviewed |

This update keeps your user pool, client, table, bucket and the original routes. It **adds** one index (`gsi2`), TTL, point-in-time recovery, bucket encryption, the `INDIVIDUAL` group, the new routes and a narrower IAM policy, and **removes** the old claim route. Existing users keep their logins; on first sign-in they choose a role on the new onboarding screen.

### Make yourself admin

```bash
aws cognito-idp admin-add-user-to-group --user-pool-id <UserPoolId> --username <email> --group-name ADMIN
```

Then sign out and back in. Admin rights only ever come from this group; no request from the browser can grant them.

### Migrate existing donations (once, after deploy)

```bash
cd backend
TABLE=<TableName output> node scripts/migrate.ts          # dry run, prints planned changes
TABLE=<TableName output> node scripts/migrate.ts --apply
```

It adds owner index keys and totals to WarmConnect donations and counts old claims as delivered. Nothing is deleted.

## 3. Run the frontend

```bash
cd frontend
cp .env.example .env.local      # your existing .env.local already has the right values
npm install
npm run dev                     # http://localhost:5173
npm run build                   # type-checks, then builds to dist/
```

Env values come from the stack outputs (`ApiUrl`, `UserPoolId`, `ClientId`). They are public identifiers, not secrets. Host `dist/` on any static host (S3 + CloudFront, Amplify Hosting) with SPA fallback to `index.html`, and set `WebOrigin` to that origin.

## 4. Configuration

All thresholds live in `backend/src/config.ts` and can be overridden with Lambda environment variables: `VERIFY_HIGH_CONFIDENCE` (0.85), `VERIFY_MEDIUM_CONFIDENCE` (0.6), `VERIFY_AUTO_APPROVE_ROLES` (NGO,VOLUNTEER; individuals are never auto-approved), `TRUST_*`, `FAIR_*`, `MATCH_SAME_CITY_ONLY`, `REQUEST_MAX_*`, `HANDOVER_MAX_CODE_ATTEMPTS`. See `docs/DATA_MODEL.md` for what each controls.

## 5. Testing

- `backend`: `npm test` runs the real Lambda handler against an in-memory DynamoDB that evaluates actual condition/update expressions and transactions (it rejects unused placeholders like real DynamoDB). It covers all seven brief scenarios, concurrent job acceptance, parallel allocation runs, an injected mid-transaction race, duplicate prevention and permission checks.
- `tools/local-e2e`: drives the built UI in Chrome against the same handler. Build the frontend with `VITE_API_URL=http://localhost:8787/api VITE_USER_POOL_ID=ap-south-1_LOCALTEST VITE_USER_POOL_CLIENT_ID=localclient npx vite build --outDir ../tools/local-e2e/dist`, then `node server.ts dist` and `python3 e2e.py` in that folder (needs `pip install playwright`; set `CHROME` to a Chrome path or run `playwright install chromium`). It uses unsigned local test tokens, so it only works against this local server.

## 6. What needs your live AWS environment

Verified locally with stubs, so confirm after deploying: Cognito sign-up, email codes and password reset; real S3 presigned uploads and signed image URLs; Bedrock recognition and PDF/image document checks (depends on your model); Cognito group sync on verification; and CORS from your hosted origin. Email/SNS notifications are not implemented; notifications are in-app.

## Privacy and safety

Addresses and phone numbers are shown only to the people doing an active handover. Verification documents are stored privately and only admins get 5-minute links. Individuals' circumstances are visible to admins only. AI is described as assistance; it never makes the final donation decision and never claims to verify identity.

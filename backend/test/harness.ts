/** Drives the real Lambda handler against the in-memory table with stubbed S3, Bedrock and Cognito. */
import { deps } from '../src/deps.ts';
import { handler } from '../src/handler.ts';
import { FakeDynamo } from './fakeDynamo.ts';

export interface World {
  db: FakeDynamo;
  clock: { now: Date };
  ai: { clothing: unknown; documents: unknown; fail: boolean };
  groups: [string, string][];
}

export function setup(): World {
  const db = new FakeDynamo();
  const clock = { now: new Date('2026-12-01T10:00:00Z') };
  const ai = { clothing: { itemName: 'Navy puffer jacket', category: 'Jackets', colour: 'navy', features: ['hood'], description: 'Warm padded jacket', isWinterItem: true, confidence: 'high' } as unknown,
    documents: { confidence: 0.95, issues: [], summary: 'Consistent' } as unknown, fail: false };
  const groups: [string, string][] = [];
  Object.assign(deps, {
    table: 'test', bucket: 'test', db,
    now: () => new Date(clock.now),
    random: () => 0.99,
    signGet: async (key: string) => `https://signed.example/${key}`,
    presignPost: async (key: string) => ({ url: 'https://upload.example', fields: { key } }),
    objectExists: async () => true,
    readObject: async (key: string) => ({ contentType: key.includes('verification') ? 'application/pdf' : 'image/jpeg', bytes: new Uint8Array([1, 2, 3]) }),
    converse: async (content: any[]) => {
      if (ai.fail) throw new Error('bedrock down');
      const prompt = JSON.stringify(content[content.length - 1]);
      return JSON.stringify(prompt.includes('verification team') ? ai.documents : ai.clothing);
    },
    addToGroup: async (u: string, g: string) => { groups.push([u, g]); },
  });
  return { db, clock, ai, groups };
}

export interface Res { status: number; body: any }

export async function call(user: string | null, routeKey: string, opts: { body?: unknown; id?: string; qs?: Record<string, string>; admin?: boolean } = {}): Promise<Res> {
  const event: any = {
    routeKey,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    pathParameters: opts.id ? { id: opts.id } : undefined,
    queryStringParameters: opts.qs,
    requestContext: user ? { authorizer: { jwt: { claims: { sub: user, email: `${user}@example.com`, ...(opts.admin ? { 'cognito:groups': '[ADMIN]' } : {}) } } } } : {},
  };
  const out = await handler(event);
  return { status: out.statusCode, body: JSON.parse(out.body) };
}

/** Asserting variant: throws with the API error so test failures are readable. */
export async function ok(user: string | null, routeKey: string, opts: Parameters<typeof call>[2] = {}) {
  const r = await call(user, routeKey, opts);
  if (r.status !== 200) throw new Error(`${routeKey} -> ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
}

export const ADMIN = 'admin-1';
export const admin = (routeKey: string, opts: Parameters<typeof call>[2] = {}) => ok(ADMIN, routeKey, { ...opts, admin: true });

export async function profile(user: string, role: string, city = 'Pune', name = `User ${user}`) {
  return ok(user, 'PUT /me', { body: { displayName: name, city, role, phone: '+91 98765 43210' } });
}

/** A verified NGO / volunteer / individual, going through the real verification flow. */
export async function verified(world: World, user: string, role: 'NGO' | 'VOLUNTEER' | 'INDIVIDUAL', city = 'Pune', name?: string) {
  await profile(user, role, city, name);
  const { key } = await ok(user, 'POST /uploads/presigned-url', { body: { contentType: 'application/pdf', purpose: 'verification' } });
  const details = role === 'NGO'
    ? { organisationName: name ?? 'Warm Hands Trust', registrationNumber: 'MH/123/2020', contactPerson: 'Asha', address: '12 MG Road', about: 'Winter relief for families' }
    : role === 'VOLUNTEER'
      ? { fullName: name ?? 'Ravi Kumar', idType: 'Aadhaar', idLast4: '1234', city, acknowledgedRules: true }
      : { fullName: name ?? 'Meera Devi', city, circumstances: 'Lost my job and need warm clothes for my children' };
  const res = await ok(user, 'POST /verification', { body: { ...details, documentKeys: [key] } });
  if (res.status !== 'VERIFIED') await admin('POST /admin/verifications/{id}/decision', { id: user, body: { decision: 'APPROVE' } });
  return res;
}

export async function donate(user: string, fields: Record<string, unknown> = {}) {
  const { key } = await ok(user, 'POST /uploads/presigned-url', { body: { contentType: 'image/jpeg' } });
  await ok(user, 'POST /ai/recognize-clothing', { body: { imageKey: key } });
  return ok(user, 'POST /donations', { body: {
    name: 'Navy puffer jacket', category: 'Jackets', size: 'M', condition: 'Good', quantity: 3, city: 'Pune',
    description: 'Warm padded jacket, washed', imageKey: key, fulfilment: 'DROPOFF', pickupAddress: '4 Lake View, Pune', ...fields,
  } });
}

/** Donor creates a donation and an admin approves it, which triggers allocation. */
export async function liveDonation(user: string, fields: Record<string, unknown> = {}) {
  const d = await donate(user, fields);
  if (d.status === 'PENDING') await admin('POST /donations/{id}/approve', { id: d.id, body: { approve: true } });
  return d.id as string;
}

export async function request(user: string, fields: Record<string, unknown> = {}) {
  return ok(user, 'POST /requests', { body: {
    category: 'Jackets', size: 'M', quantity: 2, city: 'Pune', urgency: 'MEDIUM', reason: 'Families in the shelter need jackets',
    receivingMethod: 'SELF_PICKUP', ...fields,
  } });
}

export const mine = async (user: string) => (await ok(user, 'GET /allocations/mine')).items as any[];

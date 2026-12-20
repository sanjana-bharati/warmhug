/**
 * Verification for NGOs, volunteers and individuals in need. Documents stay in private S3;
 * AI flags inconsistencies; admins decide every uncertain case and every individual.
 */
import type { Ctx } from './context.ts';
import { deps } from './deps.ts';
import { HttpError, text, optionalText, oneOf } from './http.ts';
import { checkDocuments } from './ai.ts';
import { config } from './config.ts';
import { get, put, update, queryAll, batchGet, nowIso, type Item } from './store.ts';
import { notify } from './notify.ts';
import { trustTier } from './trust.ts';
import { audit } from './audit.ts';

const ID_TYPES = ['Aadhaar', 'Passport', 'Driving licence', 'Voter ID', 'PAN', 'Other government ID'] as const;

function detailsFor(role: string, b: any): Record<string, unknown> {
  switch (role) {
    case 'NGO': return {
      organisationName: text(b.organisationName, 'organisation name', 120),
      registrationNumber: text(b.registrationNumber, 'registration number', 60),
      contactPerson: text(b.contactPerson, 'contact person', 80),
      website: optionalText(b.website, 'website', 200),
      address: text(b.address, 'registered address', 300),
      about: text(b.about, 'description of your work', 1000),
    };
    case 'VOLUNTEER': {
      if (b.acknowledgedRules !== true) throw new HttpError(400, 'Please accept the delivery and safety rules');
      const last4 = text(b.idLast4, 'last 4 characters of your ID', 4, 4);
      return {
        fullName: text(b.fullName, 'full name', 80), idType: oneOf(b.idType, ID_TYPES, 'ID type'), idLast4: last4,
        city: text(b.city, 'city', 60), transport: optionalText(b.transport, 'transport', 80), acknowledgedRules: true,
      };
    }
    case 'INDIVIDUAL': return {
      fullName: text(b.fullName, 'full name', 80), city: text(b.city, 'city', 60),
      circumstances: text(b.circumstances, 'description of your situation', 1000, 10),
      referral: optionalText(b.referral, 'referral', 200),
    };
    default: throw new HttpError(400, 'Donor accounts do not need document verification');
  }
}

export async function myVerification(ctx: Ctx) {
  const p = await ctx.requireUser();
  const v = await get(`VERIFICATION#${p.userId}`, true);
  return {
    role: p.role, status: p.verificationStatus,
    record: v ? { status: v.status, submittedAt: v.submittedAt, decidedAt: v.decidedAt, note: v.note, details: v.details,
      documentCount: v.documentKeys?.length ?? 0, aiLevel: v.ai?.level, history: v.history ?? [] } : null,
  };
}

export async function submitVerification(ctx: Ctx, body: any) {
  const p = await ctx.requireUser();
  if (!['NGO', 'VOLUNTEER', 'INDIVIDUAL'].includes(p.role)) throw new HttpError(400, 'Donor accounts do not need document verification');
  if (['PENDING', 'VERIFIED'].includes(p.verificationStatus)) throw new HttpError(409, `Your verification is already ${p.verificationStatus.toLowerCase()}`);
  const details = detailsFor(p.role, body);
  const keys: unknown[] = Array.isArray(body.documentKeys) ? body.documentKeys : [];
  if (keys.length < 1 || keys.length > 3) throw new HttpError(400, 'Attach between 1 and 3 documents');
  const prefix = `private/verification/${p.userId}/`;
  for (const k of keys) {
    if (typeof k !== 'string' || !k.startsWith(prefix)) throw new HttpError(403, 'Not your document');
    if (!(await deps.objectExists(k))) throw new HttpError(400, 'A document upload did not finish. Please upload it again.');
  }
  const documentKeys = keys as string[];
  const ai = await checkDocuments(p.role, details, documentKeys);
  const now = nowIso();
  const previous = await get(`VERIFICATION#${p.userId}`, true);
  const autoApprove = config.verification.autoApproveRoles.includes(p.role) && ai.level === 'high' && ai.issues.length === 0;
  const flag = ai.level === 'high' ? 'CLEAR' : ai.level === 'medium' ? 'REVIEW' : ai.level === 'low' ? 'FLAGGED' : 'AI_UNAVAILABLE';
  const history = [...(previous?.history ?? []), { at: now, action: 'SUBMITTED', by: p.userId, aiLevel: ai.level }].slice(-20);

  await put({
    pk: `VERIFICATION#${p.userId}`, gsi1pk: 'VERIFICATION#PENDING', gsi1sk: now,
    userId: p.userId, role: p.role, details, documentKeys, ai, flag, status: 'PENDING', submittedAt: now, history,
  });
  await update(p.pk, { set: { verificationStatus: 'PENDING', updatedAt: now } });

  if (autoApprove) {
    await decide(p.userId, 'APPROVE', 'Clear, high-confidence AI-assisted check', 'AI_ASSISTED');
    return { status: 'VERIFIED', autoApproved: true, ai: { level: ai.level } };
  }
  return { status: 'PENDING', autoApproved: false, ai: { level: ai.level } };
}

/** Shared by admins and the AI auto-approval path. */
export async function decide(userId: string, decision: 'APPROVE' | 'REJECT' | 'NEEDS_INFO', note: string | undefined, by: string) {
  const v = await get(`VERIFICATION#${userId}`, true);
  if (!v || v.status !== 'PENDING') throw new HttpError(409, 'This verification is not waiting for a decision');
  const status = decision === 'APPROVE' ? 'VERIFIED' : decision === 'REJECT' ? 'REJECTED' : 'NEEDS_INFO';
  const now = nowIso();
  await update(v.pk, {
    set: { status, gsi1pk: `VERIFICATION#${status}`, decidedAt: now, decidedBy: by, note: note ?? null,
      history: [...(v.history ?? []), { at: now, action: decision, by, note }].slice(-20) },
    condition: '#st = :pending', names: { '#st': 'status' }, conditionValues: { ':pending': 'PENDING' },
  });
  const profile = await get(`USER#${userId}`, true);
  if (profile) {
    const next = { ...profile, verificationStatus: status };
    await update(profile.pk, { set: { verificationStatus: status, trustTier: trustTier(next), updatedAt: now } });
    if (status === 'VERIFIED') {
      try { await deps.addToGroup(userId, profile.role); } catch (e) { console.error('cognito group sync failed', e); }
    }
  }
  const message = { VERIFIED: 'Your account is verified. Welcome to WarmHug!', REJECTED: 'Your verification was not approved.', NEEDS_INFO: 'We need a little more information to verify your account.' }[status];
  await notify(userId, 'Verification update', note ? `${message} Note: ${note}` : message, '/verification', 'VERIFICATION');
  await audit('ADMIN', by, `VERIFICATION_${decision}`, { userId, note });
  return { userId, status };
}

export async function adminDecideVerification(ctx: Ctx, userId: string, body: any) {
  ctx.requireAdmin();
  const decision = oneOf(body.decision, ['APPROVE', 'REJECT', 'NEEDS_INFO'] as const, 'decision');
  const note = optionalText(body.note, 'note', 500);
  if (decision !== 'APPROVE' && !note) throw new HttpError(400, 'Please add a note explaining the decision');
  return decide(userId, decision, note, ctx.userId!);
}

export async function adminListVerifications(ctx: Ctx, status = 'PENDING') {
  ctx.requireAdmin();
  const s = ['PENDING', 'NEEDS_INFO', 'VERIFIED', 'REJECTED'].includes(status) ? status : 'PENDING';
  const items = await queryAll({ pk: `VERIFICATION#${s}`, forward: s === 'PENDING' }, 100);
  const profiles = await batchGet(items.map(v => `USER#${v.userId}`));
  return {
    items: await Promise.all(items.map(async (v: Item) => {
      const u = profiles.get(`USER#${v.userId}`);
      return {
        userId: v.userId, role: v.role, status: v.status, flag: v.flag, ai: v.ai, details: v.details,
        submittedAt: v.submittedAt, decidedAt: v.decidedAt, note: v.note, history: v.history ?? [],
        user: u ? { displayName: u.displayName, email: u.email, city: u.city, createdAt: u.createdAt } : null,
        // Five-minute links, only ever generated for admins.
        documents: await Promise.all((v.documentKeys ?? []).map((k: string) => deps.signGet(k, 300))),
      };
    })),
  };
}

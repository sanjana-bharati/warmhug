/**
 * Bedrock-backed assistance. The AI only ever suggests: donors edit its clothing suggestions and
 * people (or clear high-confidence rules) decide verification outcomes.
 */
import type { ContentBlock } from '@aws-sdk/client-bedrock-runtime';
import { deps } from './deps.ts';
import { HttpError } from './http.ts';
import { CATEGORIES } from './domain.ts';
import { config } from './config.ts';
import { get, put, nowIso } from './store.ts';
import type { Ctx } from './context.ts';

const IMAGE: Record<string, 'jpeg' | 'png' | 'webp'> = { 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp' };

function parseJson(reply: string) {
  try { return JSON.parse(reply.slice(reply.indexOf('{'), reply.lastIndexOf('}') + 1)); }
  catch { return null; }
}

export function ownImageKey(key: unknown, userId: string) {
  if (typeof key !== 'string' || !key.startsWith(`uploads/${userId}/`) || key.length > 200) throw new HttpError(403, 'Not your image');
  return key;
}

/** Original WarmConnect recognition flow, extended with the new categories and a stored result. */
export async function recognizeClothing(ctx: Ctx, body: any) {
  await ctx.requireUser();
  const key = ownImageKey(body.imageKey, ctx.userId!);
  const file = await deps.readObject(key);
  const format = IMAGE[file.contentType];
  if (!format) throw new HttpError(400, 'Unsupported image');
  let reply: string;
  try {
    reply = await deps.converse([
      { image: { format, source: { bytes: file.bytes } } },
      { text: `Identify the donated winter item. Reply with JSON only: {"itemName","category" (one of ${CATEGORIES.join(', ')}),"colour","features":[],"description","isWinterItem":true|false,"confidence":"low|medium|high"}. Describe only what is visible. Do not guess size, cleanliness, authenticity or hidden defects.` },
    ], 500);
  } catch (e) {
    console.error('recognition failed', e);
    throw new HttpError(502, 'The AI assistant is unavailable right now. Fill in the details yourself.');
  }
  const parsed = parseJson(reply);
  if (!parsed) throw new HttpError(502, 'Could not read the AI response. Fill in the details yourself.');
  const result = {
    itemName: typeof parsed.itemName === 'string' ? parsed.itemName.slice(0, 120) : '',
    category: (CATEGORIES as readonly string[]).includes(parsed.category) ? parsed.category : 'Other',
    colour: typeof parsed.colour === 'string' ? parsed.colour.slice(0, 40) : '',
    features: Array.isArray(parsed.features) ? parsed.features.filter((f: unknown) => typeof f === 'string').slice(0, 6) : [],
    description: typeof parsed.description === 'string' ? parsed.description.slice(0, 600) : '',
    isWinterItem: parsed.isWinterItem !== false,
    confidence: ['low', 'medium', 'high'].includes(parsed.confidence) ? parsed.confidence : 'low',
  };
  // Kept server-side so the review policy never trusts a confidence value sent by the browser.
  await put({ pk: `AIRESULT#${key}`, userId: ctx.userId, result, createdAt: nowIso(), ttl: Math.floor(deps.now().getTime() / 1000) + 30 * 86400 });
  return result;
}

export async function storedRecognition(key: string, userId: string) {
  const r = await get(`AIRESULT#${key}`);
  return r && r.userId === userId ? r.result : null;
}

export type CheckLevel = 'high' | 'medium' | 'low' | 'unavailable';
export interface DocumentCheck { level: CheckLevel; confidence: number | null; issues: string[]; summary: string }

/**
 * AI-assisted consistency check of submitted verification documents against the stated details.
 * It flags inconsistencies; it does not and cannot prove identity or authenticity.
 */
export async function checkDocuments(role: string, details: Record<string, unknown>, keys: string[]): Promise<DocumentCheck> {
  try {
    const content: ContentBlock[] = [];
    for (const [i, key] of keys.entries()) {
      const file = await deps.readObject(key);
      if (IMAGE[file.contentType]) content.push({ image: { format: IMAGE[file.contentType], source: { bytes: file.bytes } } });
      else if (file.contentType === 'application/pdf') content.push({ document: { format: 'pdf', name: `document${i + 1}`, source: { bytes: file.bytes } } });
    }
    if (!content.length) return { level: 'low', confidence: 0, issues: ['No readable document was provided'], summary: 'No readable documents.' };
    content.push({ text: `You assist a charity's verification team. A user applying as ${role} gave these details: ${JSON.stringify(details)}.
Compare the attached documents with the details. Report only visible inconsistencies (names, numbers, dates, organisation names, expiry, legibility).
You cannot verify authenticity or identity. Reply with JSON only: {"confidence": number between 0 and 1 that the documents are legible and consistent with the details, "issues": [short strings], "summary": "one sentence"}.` });
    const parsed = parseJson(await deps.converse(content, 400));
    if (!parsed || typeof parsed.confidence !== 'number') return { level: 'unavailable', confidence: null, issues: ['AI response could not be read'], summary: '' };
    const confidence = Math.max(0, Math.min(1, parsed.confidence));
    const issues = Array.isArray(parsed.issues) ? parsed.issues.filter((s: unknown) => typeof s === 'string').slice(0, 8) : [];
    const { highConfidence, mediumConfidence } = config.verification;
    const level: CheckLevel = confidence >= highConfidence ? 'high' : confidence >= mediumConfidence ? 'medium' : 'low';
    return { level, confidence, issues, summary: typeof parsed.summary === 'string' ? parsed.summary.slice(0, 300) : '' };
  } catch (e) {
    console.error('document check failed', e);
    return { level: 'unavailable', confidence: null, issues: ['AI check unavailable — manual review needed'], summary: '' };
  }
}

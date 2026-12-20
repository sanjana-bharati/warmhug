import { deps } from './deps.ts';
import { HttpError } from './http.ts';
import { config } from './config.ts';
import type { Ctx } from './context.ts';

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const DOC_TYPES = [...IMAGE_TYPES, 'application/pdf'];

/**
 * Short-lived presigned POST. Donation photos go under uploads/<user>/ (as before); verification
 * documents under private/verification/<user>/, which is never exposed through a public URL.
 */
export async function presign(ctx: Ctx, body: any) {
  if (!ctx.userId) throw new HttpError(401, 'Please sign in');
  const p = await ctx.profile();
  if (p?.suspended) throw new HttpError(403, 'Your account is suspended');
  const purpose = body.purpose === 'verification' ? 'verification' : 'donation';
  const allowed = purpose === 'verification' ? DOC_TYPES : IMAGE_TYPES;
  if (!allowed.includes(body.contentType)) throw new HttpError(400, purpose === 'verification' ? 'Use JPEG, PNG, WebP or PDF' : 'Use JPEG, PNG or WebP');
  const key = purpose === 'verification' ? `private/verification/${ctx.userId}/${deps.id()}` : `uploads/${ctx.userId}/${deps.id()}`;
  const max = purpose === 'verification' ? config.uploads.documentMaxBytes : config.uploads.imageMaxBytes;
  const post = await deps.presignPost(key, body.contentType, max);
  return { key, maxBytes: max, ...post };
}

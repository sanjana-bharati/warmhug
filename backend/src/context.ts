/**
 * Who is calling and what they may do. Authorization is decided here, server-side, from
 * the verified JWT and the user's profile record — never from anything the browser sends.
 */
import { HttpError } from './http.ts';
import { get, type Item } from './store.ts';
import type { Role } from './domain.ts';

export interface Ctx {
  userId: string | null;
  email: string;
  isAdmin: boolean;
  profile: () => Promise<Item | undefined>;
  /** Signed in, has a profile and is not suspended. */
  requireUser: () => Promise<Item>;
  /** Signed in with the given role and a VERIFIED status. */
  requireRole: (...roles: Role[]) => Promise<Item>;
  requireAdmin: () => void;
}

export function makeCtx(event: any): Ctx {
  const claims = event.requestContext?.authorizer?.jwt?.claims;
  const userId: string | null = claims?.sub ?? null;
  const groups = String(claims?.['cognito:groups'] ?? '').replace(/[\[\]"]/g, '').split(/[\s,]+/).filter(Boolean);
  const isAdmin = groups.includes('ADMIN');
  let cached: Promise<Item | undefined> | undefined;
  const profile = () => (cached ??= userId ? get(`USER#${userId}`, true) : Promise.resolve(undefined));

  const requireUser = async () => {
    if (!userId) throw new HttpError(401, 'Please sign in');
    const p = await profile();
    if (!p) throw new HttpError(428, 'Please complete your profile first');
    if (p.suspended) throw new HttpError(403, 'Your account is suspended. Contact the WarmHug team.');
    return p;
  };
  return {
    userId, email: claims?.email ?? '', isAdmin, profile, requireUser,
    requireRole: async (...roles) => {
      const p = await requireUser();
      if (!roles.includes(p.role)) throw new HttpError(403, `This action is for ${roles.map(r => r.toLowerCase()).join(' or ')} accounts`);
      if (p.verificationStatus !== 'VERIFIED') throw new HttpError(403, 'Your account needs to be verified first');
      return p;
    },
    requireAdmin: () => {
      if (!userId) throw new HttpError(401, 'Please sign in');
      if (!isAdmin) throw new HttpError(403, 'Admins only');
    },
  };
}

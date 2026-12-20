import { deps } from './deps.ts';
import { put, nowIso } from './store.ts';

/** Append-only log. kind ALLOCATION holds every allocation decision; ADMIN holds moderation actions. */
export async function audit(kind: 'ALLOCATION' | 'ADMIN', actor: string, action: string, details: Record<string, unknown>) {
  const at = nowIso();
  try {
    await put({ pk: `AUDIT#${deps.id()}`, gsi1pk: `AUDIT#${kind}`, gsi1sk: at, kind, actor, action, details, createdAt: at });
  } catch (e) {
    console.error('audit write failed', e);
  }
}

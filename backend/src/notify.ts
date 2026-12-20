/** In-app notifications. Each is a small item in the user's NOTIFY# partition. */
import { deps } from './deps.ts';
import { put, query, update, get, nowIso } from './store.ts';
import { HttpError } from './http.ts';

export async function notify(userId: string | undefined, title: string, body: string, link = '/dashboard', type = 'INFO') {
  if (!userId) return;
  const at = nowIso();
  try {
    await put({ pk: `NOTIF#${deps.id()}`, gsi1pk: `NOTIFY#${userId}`, gsi1sk: at, userId, type, title, body, link, read: false, createdAt: at });
  } catch (e) {
    // A notification must never undo the action that caused it.
    console.error('notify failed', e);
  }
}

export async function listNotifications(userId: string) {
  const { items } = await query({ pk: `NOTIFY#${userId}`, limit: 50 });
  return {
    items: items.map(({ pk, gsi1pk, gsi1sk, userId: _u, ...n }) => ({ id: pk.slice(6), ...n })),
    unread: items.filter(n => !n.read).length,
  };
}

export async function markRead(userId: string, ids: unknown) {
  const targets = Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string').slice(0, 50) : null;
  const list = targets ?? (await query({ pk: `NOTIFY#${userId}`, limit: 50 })).items.filter(n => !n.read).map(n => n.pk.slice(6));
  for (const id of list) {
    const n = await get(`NOTIF#${id}`);
    if (!n) continue;
    if (n.userId !== userId) throw new HttpError(403, 'Not your notification');
    await update(n.pk, { set: { read: true } });
  }
  return { updated: list.length };
}

/** Thin, typed helpers over the single DynamoDB table. */
import { BatchGetCommand, GetCommand, PutCommand, QueryCommand, TransactWriteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { deps } from './deps.ts';

export type Item = Record<string, any>;

export async function get(pk: string, consistent = false): Promise<Item | undefined> {
  const out = await deps.db.send(new GetCommand({ TableName: deps.table, Key: { pk }, ConsistentRead: consistent }));
  return out.Item;
}

export async function put(item: Item, condition?: string, names?: Record<string, string>) {
  await deps.db.send(new PutCommand({
    TableName: deps.table, Item: item,
    ...(condition ? { ConditionExpression: condition } : {}),
    ...(names ? { ExpressionAttributeNames: names } : {}),
  }));
}

export interface UpdateSpec {
  set?: Record<string, unknown>;
  add?: Record<string, number>;
  remove?: string[];
  /** Raw extra SET clauses, e.g. `timeline = list_append(if_not_exists(timeline, :empty), :t)`. */
  raw?: string[];
  values?: Record<string, unknown>;
  condition?: string;
  conditionValues?: Record<string, unknown>;
  names?: Record<string, string>;
}

/** Builds an UpdateExpression with safe placeholders for every attribute name. */
export function buildUpdate(pk: string, spec: UpdateSpec) {
  const names: Record<string, string> = { ...(spec.names ?? {}) };
  const values: Record<string, unknown> = { ...(spec.values ?? {}), ...(spec.conditionValues ?? {}) };
  const sets: string[] = [];
  const adds: string[] = [];
  let i = 0;
  for (const [k, v] of Object.entries(spec.set ?? {})) {
    if (v === undefined) continue;
    const n = `#u${i}`, p = `:u${i++}`;
    names[n] = k; values[p] = v; sets.push(`${n} = ${p}`);
  }
  for (const [k, v] of Object.entries(spec.add ?? {})) {
    const n = `#u${i}`, p = `:u${i++}`;
    names[n] = k; values[p] = v; adds.push(`${n} ${p}`);
  }
  const removes = (spec.remove ?? []).map(k => { const n = `#u${i++}`; names[n] = k; return n; });
  sets.push(...(spec.raw ?? []));
  const parts = [
    sets.length ? `SET ${sets.join(', ')}` : '',
    adds.length ? `ADD ${adds.join(', ')}` : '',
    removes.length ? `REMOVE ${removes.join(', ')}` : '',
  ].filter(Boolean);
  return {
    TableName: deps.table, Key: { pk },
    UpdateExpression: parts.join(' '),
    ...(spec.condition ? { ConditionExpression: spec.condition } : {}),
    ...(Object.keys(names).length ? { ExpressionAttributeNames: names } : {}),
    ...(Object.keys(values).length ? { ExpressionAttributeValues: values } : {}),
  };
}

export async function update(pk: string, spec: UpdateSpec): Promise<Item> {
  const out = await deps.db.send(new UpdateCommand({ ...buildUpdate(pk, spec), ReturnValues: 'ALL_NEW' }));
  return out.Attributes ?? {};
}

export async function transact(items: object[]) {
  await deps.db.send(new TransactWriteCommand({ TransactItems: items as any }));
}

export interface QuerySpec {
  index?: 'gsi1' | 'gsi2';
  pk: string;
  skPrefix?: string;
  limit?: number;
  forward?: boolean;
  cursor?: Item;
}

export async function query(spec: QuerySpec): Promise<{ items: Item[]; cursor?: Item }> {
  const index = spec.index ?? 'gsi1';
  const values: Record<string, unknown> = { ':p': spec.pk };
  let expr = `${index}pk = :p`;
  if (spec.skPrefix) { expr += ` AND begins_with(${index}sk, :s)`; values[':s'] = spec.skPrefix; }
  const out = await deps.db.send(new QueryCommand({
    TableName: deps.table, IndexName: index,
    KeyConditionExpression: expr, ExpressionAttributeValues: values,
    ScanIndexForward: spec.forward ?? false,
    ...(spec.limit ? { Limit: spec.limit } : {}),
    ...(spec.cursor ? { ExclusiveStartKey: spec.cursor } : {}),
  }));
  return { items: out.Items ?? [], cursor: out.LastEvaluatedKey };
}

/** Reads every page up to `max` items. */
export async function queryAll(spec: QuerySpec, max = 500): Promise<Item[]> {
  const all: Item[] = [];
  let cursor: Item | undefined;
  do {
    const page = await query({ ...spec, cursor, limit: Math.min(100, max - all.length) });
    all.push(...page.items);
    cursor = page.cursor;
  } while (cursor && all.length < max);
  return all;
}

export async function count(index: 'gsi1' | 'gsi2', pk: string): Promise<number> {
  let total = 0;
  let cursor: Item | undefined;
  do {
    const out = await deps.db.send(new QueryCommand({
      TableName: deps.table, IndexName: index, Select: 'COUNT',
      KeyConditionExpression: `${index}pk = :p`, ExpressionAttributeValues: { ':p': pk },
      ...(cursor ? { ExclusiveStartKey: cursor } : {}),
    }));
    total += out.Count ?? 0;
    cursor = out.LastEvaluatedKey;
  } while (cursor);
  return total;
}

export async function batchGet(pks: string[]): Promise<Map<string, Item>> {
  const unique = [...new Set(pks.filter(Boolean))];
  const found = new Map<string, Item>();
  for (let i = 0; i < unique.length; i += 100) {
    let keys = unique.slice(i, i + 100).map(pk => ({ pk }));
    for (let attempt = 0; keys.length && attempt < 5; attempt++) {
      const out = await deps.db.send(new BatchGetCommand({ RequestItems: { [deps.table]: { Keys: keys } } }));
      for (const item of out.Responses?.[deps.table] ?? []) found.set(item.pk, item);
      keys = (out.UnprocessedKeys?.[deps.table]?.Keys ?? []) as { pk: string }[];
    }
  }
  return found;
}

export const isConflict = (e: unknown) =>
  ['ConditionalCheckFailedException', 'TransactionCanceledException'].includes((e as Error)?.name);

/** Re-runs an optimistic read-check-write block when a conditional write loses a race. */
export async function withRetry<T>(fn: () => Promise<T>, attempts = 5): Promise<T> {
  for (let i = 1; ; i++) {
    try { return await fn(); }
    catch (e) { if (!isConflict(e) || i >= attempts) throw e; }
  }
}

export const nowIso = () => deps.now().toISOString();

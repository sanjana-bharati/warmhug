/**
 * One-off, idempotent migration of records written by the original WarmConnect backend.
 *
 *   TABLE=<table name> node scripts/migrate.ts            # dry run: prints what would change
 *   TABLE=<table name> node scripts/migrate.ts --apply    # writes the changes
 *
 * What it does, per legacy DONATION# record:
 *  - adds the owner index keys (gsi2pk/gsi2sk) so donors see their past donations;
 *  - reconstructs `quantity` from `available` + legacy CLAIM# quantities;
 *  - records legacy claimed units as `completedQty` (they were handed out under the old model);
 *  - maps status CLAIMED to the new quantity-derived status.
 * Nothing is deleted. Legacy CLAIM# items are left in place for audit.
 */
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, ScanCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { donationStatusFor, donationPartition } from '../src/domain.ts';

const TABLE = process.env.TABLE;
if (!TABLE) { console.error('Set TABLE to the DynamoDB table name (stack output TableName)'); process.exit(1); }
const apply = process.argv.includes('--apply');
const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));

const items: Record<string, any>[] = [];
let start: Record<string, any> | undefined;
do {
  const page = await db.send(new ScanCommand({ TableName: TABLE, ExclusiveStartKey: start }));
  items.push(...(page.Items ?? []));
  start = page.LastEvaluatedKey;
} while (start);

const claimed = new Map<string, number>();
for (const c of items.filter(i => String(i.pk).startsWith('CLAIM#'))) claimed.set(c.donationId, (claimed.get(c.donationId) ?? 0) + (c.quantity ?? 0));

let changed = 0;
for (const d of items.filter(i => String(i.pk).startsWith('DONATION#'))) {
  if (d.quantity !== undefined && d.gsi2pk) continue;
  const id = String(d.pk).slice(9);
  const legacyClaimed = claimed.get(id) ?? 0;
  const quantity = (d.available ?? 0) + (d.allocatedQty ?? 0) + (d.completedQty ?? 0) + legacyClaimed;
  const completedQty = (d.completedQty ?? 0) + legacyClaimed;
  const live = ['AVAILABLE', 'CLAIMED'].includes(d.status);
  const status = live ? donationStatusFor(quantity, d.available ?? 0, d.allocatedQty ?? 0, completedQty) : d.status;
  const set = {
    gsi2pk: `OWNER#${d.donorId}`, gsi2sk: `DONATION#${d.createdAt}`, quantity, completedQty, allocatedQty: d.allocatedQty ?? 0,
    status, gsi1pk: donationPartition(status), fulfilment: d.fulfilment ?? 'DROPOFF',
  };
  console.log(`${apply ? 'UPDATE' : 'WOULD UPDATE'} ${d.pk}: ${d.status} -> ${status}, quantity ${quantity} (legacy claimed ${legacyClaimed})`);
  changed++;
  if (!apply) continue;
  const names: Record<string, string> = {}, values: Record<string, unknown> = {};
  const expr = Object.entries(set).map(([k, v], i) => { names[`#a${i}`] = k; values[`:v${i}`] = v; return `#a${i} = :v${i}`; }).join(', ');
  await db.send(new UpdateCommand({ TableName: TABLE, Key: { pk: d.pk }, UpdateExpression: `SET ${expr}`,
    ConditionExpression: 'attribute_exists(pk)', ExpressionAttributeNames: names, ExpressionAttributeValues: values }));
}
console.log(`${changed} donation record(s) ${apply ? 'migrated' : 'need migration'}. ${apply ? '' : 'Re-run with --apply to write.'}`);

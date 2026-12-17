import { randomUUID } from 'node:crypto';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand, TransactWriteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime';

const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const s3 = new S3Client({});
const ai = new BedrockRuntimeClient({});
const { TABLE, BUCKET, MODEL_ID } = process.env;
const TYPES: Record<string, 'jpeg' | 'png' | 'webp'> = { 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp' };
const CATEGORIES = ['Jackets', 'Sweaters', 'Blankets', 'Shoes', 'Socks', 'Caps', 'Other'];

class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }
const text = (v: unknown, name: string, max = 200) => {
  if (typeof v !== 'string' || !v.trim() || v.length > max) throw new HttpError(400, `Invalid ${name}`);
  return v.trim();
};
const count = (v: unknown) => {
  if (!Number.isInteger(v) || (v as number) < 1 || (v as number) > 500) throw new HttpError(400, 'Invalid quantity');
  return v as number;
};
const ownImage = (key: unknown, user: string) => {
  const k = text(key, 'imageKey');
  if (!k.startsWith(`uploads/${user}/`)) throw new HttpError(403, 'Not your image');
  return k;
};

const card = async ({ pk, donorId, imageKey, gsi1pk, gsi1sk, ...d }: any) => ({ id: pk.slice(9), ...d,
  imageUrl: await getSignedUrl(s3, new GetObjectCommand({ Bucket: BUCKET, Key: imageKey }), { expiresIn: 900 }) });

async function recognize(key: string) {
  const file = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: key }));
  const format = TYPES[file.ContentType ?? ''];
  if (!format) throw new HttpError(400, 'Unsupported image');
  const out = await ai.send(new ConverseCommand({
    modelId: MODEL_ID,
    messages: [{ role: 'user', content: [
      { image: { format, source: { bytes: await file.Body!.transformToByteArray() } } },
      { text: `Identify the donated winter item. Reply with JSON only: {"itemName","category" (one of ${CATEGORIES}),"colour","features":[],"description","confidence":"low|medium|high"}. Do not guess size, cleanliness or hidden defects.` },
    ] }],
    inferenceConfig: { maxTokens: 500 },
  }), { abortSignal: AbortSignal.timeout(20000) });
  const reply = out.output?.message?.content?.find(c => c.text)?.text ?? '';
  try { return JSON.parse(reply.slice(reply.indexOf('{'), reply.lastIndexOf('}') + 1)); }
  catch { throw new HttpError(502, 'Could not read the AI response. Fill in the details yourself.'); }
}

export async function handler(event: any) {
  try {
    const claims = event.requestContext.authorizer.jwt.claims;
    const user: string = claims.sub;
    const groups = String(claims['cognito:groups'] ?? '').replace(/[\[\]]/g, '').split(/[\s,]+/);
    const need = (...roles: string[]) => { if (!roles.some(r => groups.includes(r))) throw new HttpError(403, 'Not allowed'); };
    const body = event.body ? JSON.parse(event.body) : {};
    const id: string = event.pathParameters?.id;
    let result: unknown;

    switch (event.routeKey) {
      case 'POST /uploads/presigned-url': {
        if (!TYPES[body.contentType]) throw new HttpError(400, 'Use JPEG, PNG or WebP');
        const key = `uploads/${user}/${randomUUID()}`;
        const post = await createPresignedPost(s3, { Bucket: BUCKET!, Key: key, Expires: 300,
          Fields: { 'Content-Type': body.contentType },
          Conditions: [['content-length-range', 1, 3_500_000], ['eq', '$Content-Type', body.contentType]] });
        result = { key, ...post };
        break;
      }
      case 'POST /ai/recognize-clothing':
        result = await recognize(ownImage(body.imageKey, user));
        break;
      case 'POST /donations': {
        if (!CATEGORIES.includes(body.category)) throw new HttpError(400, 'Invalid category');
        if (!['New', 'Like New', 'Good'].includes(body.condition)) throw new HttpError(400, 'Invalid condition');
        const createdAt = new Date().toISOString();
        const item = { pk: `DONATION#${randomUUID()}`, gsi1pk: 'DONATION#PENDING', gsi1sk: createdAt, createdAt,
          donorId: user, status: 'PENDING', name: text(body.name, 'name'), category: body.category,
          size: text(body.size, 'size', 20), condition: body.condition, city: text(body.city, 'city', 60),
          description: text(body.description, 'description', 1000), available: count(body.quantity),
          imageKey: ownImage(body.imageKey, user) };
        await db.send(new PutCommand({ TableName: TABLE, Item: item }));
        result = { id: item.pk.slice(9), status: item.status };
        break;
      }
      case 'GET /donations': {
        const page = await db.send(new QueryCommand({ TableName: TABLE, IndexName: 'gsi1', Limit: 20,
          KeyConditionExpression: 'gsi1pk = :p', ExpressionAttributeValues: { ':p': 'DONATION#AVAILABLE' },
          ScanIndexForward: false,
          ExclusiveStartKey: event.queryStringParameters?.cursor
            ? JSON.parse(Buffer.from(event.queryStringParameters.cursor, 'base64url').toString()) : undefined }));
        result = { items: await Promise.all((page.Items ?? []).map(card)),
          cursor: page.LastEvaluatedKey && Buffer.from(JSON.stringify(page.LastEvaluatedKey)).toString('base64url') };
        break;
      }
      case 'GET /admin/pending-donations': {
        need('ADMIN');
        const page = await db.send(new QueryCommand({ TableName: TABLE, IndexName: 'gsi1', Limit: 50,
          KeyConditionExpression: 'gsi1pk = :p', ExpressionAttributeValues: { ':p': 'DONATION#PENDING' } }));
        result = { items: await Promise.all((page.Items ?? []).map(card)) };
        break;
      }
      case 'POST /donations/{id}/approve': {
        need('ADMIN');
        const status = body.approve === true ? 'AVAILABLE' : 'REJECTED';
        await db.send(new UpdateCommand({ TableName: TABLE, Key: { pk: `DONATION#${id}` },
          UpdateExpression: 'SET #s = :s, gsi1pk = :g', ConditionExpression: '#s = :pending',
          ExpressionAttributeNames: { '#s': 'status' },
          ExpressionAttributeValues: { ':s': status, ':g': `DONATION#${status}`, ':pending': 'PENDING' } }));
        result = { id, status };
        break;
      }
      case 'POST /donations/{id}/claim': {
        need('VOLUNTEER', 'NGO');
        const quantity = count(body.quantity);
        const { Item } = await db.send(new GetCommand({ TableName: TABLE, Key: { pk: `DONATION#${id}` }, ConsistentRead: true }));
        if (!Item || Item.status !== 'AVAILABLE' || Item.available < quantity) throw new HttpError(409, 'Not enough items available');
        const left = Item.available - quantity;
        const status = left ? 'AVAILABLE' : 'CLAIMED';
        const claimId = randomUUID();
        await db.send(new TransactWriteCommand({ TransactItems: [
          { Update: { TableName: TABLE, Key: { pk: Item.pk },
            UpdateExpression: 'SET available = :left, #s = :s, gsi1pk = :g',
            ConditionExpression: '#s = :av AND available = :seen',
            ExpressionAttributeNames: { '#s': 'status' },
            ExpressionAttributeValues: { ':left': left, ':s': status, ':g': `DONATION#${status}`, ':av': 'AVAILABLE', ':seen': Item.available } } },
          { Put: { TableName: TABLE, Item: { pk: `CLAIM#${claimId}`, gsi1pk: `USER#${user}`, gsi1sk: new Date().toISOString(), donationId: id, quantity } } },
        ] }));
        result = { claimId, remaining: left };
        break;
      }
      default: throw new HttpError(404, 'Not found');
    }
    return { statusCode: 200, body: JSON.stringify(result) };
  } catch (e: any) {
    const conflict = ['ConditionalCheckFailedException', 'TransactionCanceledException'].includes(e.name);
    const status = e instanceof HttpError ? e.status : e instanceof SyntaxError ? 400 : conflict ? 409 : 500;
    if (status === 500) console.error(e);
    return { statusCode: status, body: JSON.stringify({ error: status === 500 ? 'Something went wrong' : conflict ? 'This item just changed. Refresh and try again.' : e.message }) };
  }
}

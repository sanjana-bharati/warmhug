/**
 * AWS access lives behind this one object so the test suite can swap in an in-memory
 * DynamoDB and stub S3, Bedrock and Cognito without touching business logic.
 */
import { randomInt, randomUUID } from 'node:crypto';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { S3Client, GetObjectCommand, HeadObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime';
import type { ContentBlock } from '@aws-sdk/client-bedrock-runtime';
import { CognitoIdentityProviderClient, AdminAddUserToGroupCommand } from '@aws-sdk/client-cognito-identity-provider';

const s3 = new S3Client({});
const bedrock = new BedrockRuntimeClient({});
const cognito = new CognitoIdentityProviderClient({});

export interface StoredObject { contentType: string; bytes: Uint8Array }

export const deps = {
  table: process.env.TABLE ?? 'warmhug-local',
  bucket: process.env.BUCKET ?? 'warmhug-local',
  db: DynamoDBDocumentClient.from(new DynamoDBClient({}), { marshallOptions: { removeUndefinedValues: true } }) as { send: (command: any) => Promise<any> },
  now: () => new Date(),
  random: () => Math.random(),
  id: () => randomUUID(),
  code: () => String(randomInt(0, 1_000_000)).padStart(6, '0'),

  signGet: (key: string, seconds = 900) =>
    getSignedUrl(s3, new GetObjectCommand({ Bucket: deps.bucket, Key: key }), { expiresIn: seconds }),
  presignPost: (key: string, contentType: string, maxBytes: number) =>
    createPresignedPost(s3, {
      Bucket: deps.bucket, Key: key, Expires: 300,
      Fields: { 'Content-Type': contentType },
      Conditions: [['content-length-range', 1, maxBytes], ['eq', '$Content-Type', contentType]],
    }),
  objectExists: async (key: string) => {
    try { await s3.send(new HeadObjectCommand({ Bucket: deps.bucket, Key: key })); return true; }
    catch { return false; }
  },
  readObject: async (key: string): Promise<StoredObject> => {
    const file = await s3.send(new GetObjectCommand({ Bucket: deps.bucket, Key: key }));
    return { contentType: file.ContentType ?? '', bytes: await file.Body!.transformToByteArray() };
  },
  /** Sends one multimodal prompt to Bedrock and returns the text reply. */
  converse: async (content: ContentBlock[], maxTokens = 600): Promise<string> => {
    const out = await bedrock.send(new ConverseCommand({
      modelId: process.env.MODEL_ID,
      messages: [{ role: 'user', content }],
      inferenceConfig: { maxTokens },
    }), { abortSignal: AbortSignal.timeout(20000) });
    return out.output?.message?.content?.find(c => c.text)?.text ?? '';
  },
  /** Keeps Cognito groups in step with verified roles. Authorization itself reads the database profile. */
  addToGroup: async (userId: string, group: string) => {
    if (!process.env.USER_POOL_ID) return;
    await cognito.send(new AdminAddUserToGroupCommand({ UserPoolId: process.env.USER_POOL_ID, Username: userId, GroupName: group }));
  },
};

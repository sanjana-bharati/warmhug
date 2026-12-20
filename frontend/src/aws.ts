/**
 * Cognito authentication (original amazon-cognito-identity-js flow, kept) and the HTTP client.
 * Only public identifiers live in the frontend; no AWS credentials or secrets.
 */
import { CognitoUserPool, CognitoUser, AuthenticationDetails, CognitoUserAttribute, CognitoUserSession } from 'amazon-cognito-identity-js';

const env = import.meta.env;
export const configured = Boolean(env.VITE_API_URL && env.VITE_USER_POOL_ID && env.VITE_USER_POOL_CLIENT_ID);
const pool = configured ? new CognitoUserPool({ UserPoolId: env.VITE_USER_POOL_ID, ClientId: env.VITE_USER_POOL_CLIENT_ID }) : null;
const who = (email: string) => {
  if (!pool) throw new Error('WarmHug is not configured. Set the VITE_ variables in frontend/.env.local.');
  return new CognitoUser({ Username: email.trim().toLowerCase(), Pool: pool });
};
const done = (res: (v?: unknown) => void, rej: (e: unknown) => void) => (e: unknown) => (e ? rej(e) : res());

/** Turns Cognito error codes into sentences people can act on. */
export function authMessage(e: any): string {
  const map: Record<string, string> = {
    NotAuthorizedException: 'Incorrect email or password.',
    UserNotFoundException: 'Incorrect email or password.',
    UsernameExistsException: 'An account with this email already exists. Try signing in.',
    UserNotConfirmedException: 'Please verify your email first. We can resend the code.',
    CodeMismatchException: 'That code is not right. Check your email and try again.',
    ExpiredCodeException: 'That code has expired. Request a new one.',
    InvalidPasswordException: 'Use at least 8 characters with upper and lower case letters, a number and a symbol.',
    LimitExceededException: 'Too many attempts. Please wait a few minutes and try again.',
    InvalidParameterException: 'Please check the details you entered.',
  };
  return map[e?.code ?? e?.name] ?? e?.message ?? 'Something went wrong. Please try again.';
}

export const signUp = (email: string, pass: string) => new Promise((res, rej) => {
  if (!pool) return rej(new Error('WarmHug is not configured.'));
  pool.signUp(email.trim().toLowerCase(), pass, [new CognitoUserAttribute({ Name: 'email', Value: email.trim().toLowerCase() })], [], done(res, rej));
});
export const verify = (email: string, code: string) => new Promise((res, rej) => who(email).confirmRegistration(code.trim(), true, done(res, rej)));
export const resendCode = (email: string) => new Promise((res, rej) => who(email).resendConfirmationCode(done(res, rej)));
export const signIn = (email: string, pass: string) => new Promise((res, rej) =>
  who(email).authenticateUser(new AuthenticationDetails({ Username: email.trim().toLowerCase(), Password: pass }), { onSuccess: res, onFailure: rej }));
export const forgotPassword = (email: string) => new Promise((res, rej) =>
  who(email).forgotPassword({ onSuccess: () => res(undefined), onFailure: rej, inputVerificationCode: () => res(undefined) }));
export const confirmPassword = (email: string, code: string, pass: string) => new Promise((res, rej) =>
  who(email).confirmPassword(code.trim(), pass, { onSuccess: () => res(undefined), onFailure: rej }));
export const signOut = () => pool?.getCurrentUser()?.signOut();
export const session = () => new Promise<CognitoUserSession | null>(res => {
  const u = pool?.getCurrentUser();
  u ? u.getSession((e: unknown, s: CognitoUserSession) => res(e || !s?.isValid() ? null : s)) : res(null);
});

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

type Method = 'GET' | 'POST' | 'PUT';

/** Authenticated call. Body present → POST unless a method is given (keeps the original call shape). */
export async function api<T = any>(path: string, body?: unknown, method?: Method): Promise<T> {
  const s = await session();
  if (!s) throw new ApiError(401, 'Please sign in again');
  return request<T>(path, body, method, s.getIdToken().getJwtToken());
}

/** Unauthenticated call for public routes (marketplace, impact). */
export const publicApi = <T = any>(path: string) => request<T>(path, undefined, 'GET');

async function request<T>(path: string, body: unknown, method: Method | undefined, token?: string): Promise<T> {
  if (!configured) throw new ApiError(0, 'WarmHug is not configured. Set the VITE_ variables in frontend/.env.local.');
  let r: Response;
  try {
    r = await fetch(env.VITE_API_URL + path, {
      method: method ?? (body === undefined ? 'GET' : 'POST'),
      headers: { ...(token ? { authorization: token } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'Cannot reach WarmHug. Check your connection and try again.');
  }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(r.status, data.error ?? data.message ?? `Request failed (${r.status})`);
  return data as T;
}

/** Presigned S3 POST upload with progress. Original flow, plus a purpose for private verification documents. */
export async function upload(file: File, purpose: 'donation' | 'verification' = 'donation', onProgress?: (pct: number) => void) {
  const max = purpose === 'verification' ? 8_000_000 : 3_500_000;
  if (file.size > max) throw new Error(`Choose a file under ${max / 1_000_000} MB`);
  const { url, fields, key } = await api<{ url: string; fields: Record<string, string>; key: string }>('/uploads/presigned-url', { contentType: file.type, purpose });
  const form = new FormData();
  Object.entries(fields).forEach(([k, v]) => form.append(k, v));
  form.append('file', file);
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.upload.onprogress = e => e.lengthComputable && onProgress?.(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error('Upload failed. Please try again.')));
    xhr.onerror = () => reject(new Error('Upload failed. Check your connection.'));
    xhr.send(form);
  });
  return key;
}

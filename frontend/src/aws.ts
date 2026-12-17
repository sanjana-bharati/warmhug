import { CognitoUserPool, CognitoUser, AuthenticationDetails, CognitoUserAttribute, CognitoUserSession } from 'amazon-cognito-identity-js';
const env = import.meta.env;
const pool = new CognitoUserPool({ UserPoolId: env.VITE_USER_POOL_ID, ClientId: env.VITE_USER_POOL_CLIENT_ID });
const who = (email: string) => new CognitoUser({ Username: email, Pool: pool });
const done = (res: (v?: unknown) => void, rej: (e: unknown) => void) => (e: unknown) => e ? rej(e) : res();

export const signUp = (email: string, pass: string) => new Promise((res, rej) =>
  pool.signUp(email, pass, [new CognitoUserAttribute({ Name: 'email', Value: email })], [], done(res, rej)));
export const verify = (email: string, code: string) => new Promise((res, rej) => who(email).confirmRegistration(code, true, done(res, rej)));
export const signIn = (email: string, pass: string) => new Promise((res, rej) =>
  who(email).authenticateUser(new AuthenticationDetails({ Username: email, Password: pass }), { onSuccess: res, onFailure: rej }));
export const signOut = () => pool.getCurrentUser()?.signOut();
export const session = () => new Promise<CognitoUserSession | null>(res => {
  const u = pool.getCurrentUser();
  u ? u.getSession((e: unknown, s: CognitoUserSession) => res(e ? null : s)) : res(null);
});

export async function api(path: string, body?: unknown) {
  const s = await session();
  if (!s) throw new Error('Please sign in again');
  const r = await fetch(env.VITE_API_URL + path, { method: body ? 'POST' : 'GET',
    headers: { authorization: s.getIdToken().getJwtToken(), ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error ?? data.message);
  return data;
}

export async function upload(file: File) {
  if (file.size > 3_500_000) throw new Error('Choose a photo under 3.5 MB');
  const { url, fields, key } = await api('/uploads/presigned-url', { contentType: file.type });
  const form = new FormData();
  Object.entries(fields as Record<string, string>).forEach(([k, v]) => form.append(k, v));
  form.append('file', file);
  if (!(await fetch(url, { method: 'POST', body: form })).ok) throw new Error('Upload failed');
  return key as string;
}

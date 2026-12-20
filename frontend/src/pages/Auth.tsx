import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import * as aws from '../aws';
import { useAuth } from '../hooks';
import { Field, Notice, Spinner } from '../ui';
import { Logo, WinterScene, Garland } from '../decor';
import { ROLE_OPTIONS, RoleCards } from './roles';
import type { Role } from '../types';

type Mode = 'in' | 'up' | 'code' | 'forgot' | 'reset';

export default function AuthPage({ mode: initial }: { mode: 'in' | 'up' }) {
  const [mode, setMode] = useState<Mode>(initial);
  const [email, setEmail] = useState('');
  const [pass, setPass] = useState('');
  const [code, setCode] = useState('');
  const [role, setRole] = useState<Role>(() => (sessionStorage.getItem('warmhug:role') as Role) || 'DONOR');
  const [msg, setMsg] = useState<{ tone: 'info' | 'error' | 'success'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const { refresh, status, profile } = useAuth();
  const navigate = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from;

  useEffect(() => setMode(initial), [initial]);
  useEffect(() => {
    if (status === 'signedIn') navigate(profile ? from ?? '/dashboard' : '/onboarding', { replace: true });
  }, [status, profile, from, navigate]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setMsg(null);
    try { await fn(); } catch (e) { setMsg({ tone: 'error', text: aws.authMessage(e) }); }
    setBusy(false);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      if (mode === 'up') {
        sessionStorage.setItem('warmhug:role', role);
        await aws.signUp(email, pass);
        setMode('code'); setMsg({ tone: 'info', text: `We sent a 6-digit code to ${email}.` });
      } else if (mode === 'code') {
        await aws.verify(email, code);
        await aws.signIn(email, pass); await refresh();
      } else if (mode === 'in') {
        try { await aws.signIn(email, pass); }
        catch (x: any) {
          if (x?.code === 'UserNotConfirmedException') { await aws.resendCode(email); setMode('code'); setMsg({ tone: 'info', text: 'Please verify your email. We sent you a new code.' }); return; }
          throw x;
        }
        await refresh();
      } else if (mode === 'forgot') {
        await aws.forgotPassword(email); setMode('reset'); setMsg({ tone: 'info', text: `If an account exists for ${email}, a reset code is on its way.` });
      } else {
        await aws.confirmPassword(email, code, pass); setMode('in'); setCode(''); setPass('');
        setMsg({ tone: 'success', text: 'Password updated. Please sign in.' });
      }
    });
  };

  const heading = { in: 'Welcome back', up: 'Join WarmHug', code: 'Verify your email', forgot: 'Reset your password', reset: 'Choose a new password' }[mode];
  const cta = { in: 'Sign in', up: 'Create account', code: 'Verify and continue', forgot: 'Send reset code', reset: 'Update password' }[mode];

  return (
    <div className="rise grid overflow-hidden rounded-[2rem] lg:grid-cols-[1.05fr_1fr] glass-strong">
      <aside className="relative hidden min-h-[640px] overflow-hidden lg:block">
        <WinterScene className="absolute inset-0 h-full w-full" />
        <Garland className="absolute inset-x-0 top-0 h-16 w-full" />
        <div className="absolute inset-x-8 bottom-8 glass p-6">
          <p className="eyebrow">Share Warmth. Spread Hope.</p>
          <p className="mt-2 font-display text-2xl text-evergreen">A jacket in your cupboard can be someone's whole winter.</p>
          <p className="mt-2 text-sm text-mist">Donors, NGOs, volunteers and neighbours in need, connected fairly and privately.</p>
        </div>
      </aside>
      <section className="p-6 sm:p-10">
        <Logo className="mb-8 lg:hidden" />
        <h1 className="font-display text-4xl text-evergreen">{heading}</h1>
        <p className="mt-2 text-sm text-mist">
          {mode === 'in' && <>New to WarmHug? <Link className="link" to="/signup">Create an account</Link></>}
          {mode === 'up' && <>Already have an account? <Link className="link" to="/signin">Sign in</Link></>}
          {mode === 'code' && 'Enter the code from your inbox. It may take a minute to arrive.'}
          {(mode === 'forgot' || mode === 'reset') && 'We will email you a code to set a new password.'}
        </p>

        <form onSubmit={submit} className="mt-8 space-y-5" noValidate={false}>
          {mode === 'up' && (
            <fieldset>
              <legend className="field-label">How would you like to help or be helped?</legend>
              <RoleCards value={role} onChange={setRole} compact />
              <p className="field-hint">{ROLE_OPTIONS.find(r => r.id === role)?.verify}</p>
            </fieldset>
          )}
          <Field label="Email">{id => <input id={id} className="input" type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} disabled={mode === 'code' || mode === 'reset'} />}</Field>
          {(mode === 'code' || mode === 'reset') && (
            <Field label={mode === 'code' ? 'Verification code' : 'Reset code'}>{id => <input id={id} className="input tracking-[0.4em]" inputMode="numeric" autoComplete="one-time-code" required maxLength={6} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} />}</Field>
          )}
          {mode !== 'forgot' && mode !== 'code' && (
            <Field label={mode === 'reset' ? 'New password' : 'Password'} hint={mode !== 'in' ? 'At least 8 characters with upper and lower case, a number and a symbol.' : undefined}>
              {id => <input id={id} className="input" type="password" autoComplete={mode === 'in' ? 'current-password' : 'new-password'} required minLength={8} value={pass} onChange={e => setPass(e.target.value)} />}
            </Field>
          )}
          {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
          <button className="btn-primary w-full" disabled={busy}>{busy && <Spinner />}{busy ? 'Please wait…' : cta}</button>
          <div className="flex flex-wrap justify-between gap-2">
            {mode === 'in' && <button type="button" className="btn-link" onClick={() => { setMode('forgot'); setMsg(null); }}>Forgot password?</button>}
            {mode === 'code' && <button type="button" className="btn-link" disabled={busy} onClick={() => run(async () => { await aws.resendCode(email); setMsg({ tone: 'info', text: 'A new code is on its way.' }); })}>Resend code</button>}
            {(mode === 'forgot' || mode === 'reset' || mode === 'code') && <button type="button" className="btn-link" onClick={() => { setMode('in'); setMsg(null); }}>Back to sign in</button>}
          </div>
        </form>
      </section>
    </div>
  );
}

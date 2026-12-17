import { FormEvent, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, NavLink, Navigate } from 'react-router-dom';
import * as aws from './aws';
import { Donate, List } from './pages';
import './index.css';

function Auth({ onDone }: { onDone: () => void }) {
  const [mode, setMode] = useState<'in' | 'up' | 'code'>('in');
  const [email, setEmail] = useState(''), [pass, setPass] = useState(''), [code, setCode] = useState('');
  const [msg, setMsg] = useState(''), [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setMsg('');
    try {
      if (mode === 'up') { await aws.signUp(email, pass); setMode('code'); setMsg('Check your email for the code.'); }
      else { if (mode === 'code') await aws.verify(email, code); await aws.signIn(email, pass); onDone(); }
    } catch (x: any) { setMsg(x.message); }
    setBusy(false);
  }
  return <form onSubmit={submit} className="box mx-auto mt-16 max-w-sm space-y-3">
    <h1 className="text-2xl font-bold">WarmConnect</h1><p>Share warmth, spread hope.</p>
    <input type="email" required placeholder="Email" value={email} onChange={e => setEmail(e.target.value)} />
    <input type="password" required placeholder="Password" value={pass} onChange={e => setPass(e.target.value)} />
    {mode === 'code' && <input required placeholder="Verification code" value={code} onChange={e => setCode(e.target.value)} />}
    {msg && <p role="alert" className="text-sm text-warm">{msg}</p>}
    <button className="btn w-full" disabled={busy}>{busy ? 'Please wait…' : { in: 'Sign in', up: 'Create account', code: 'Verify' }[mode]}</button>
    <button type="button" className="text-sm underline" onClick={() => setMode(mode === 'in' ? 'up' : 'in')}>
      {mode === 'in' ? 'New here? Create an account' : 'Back to sign in'}</button>
  </form>;
}

function App() {
  const [groups, setGroups] = useState<string[] | null>();
  const load = () => aws.session().then(s => setGroups(s ? s.getIdToken().payload['cognito:groups'] ?? [] : null));
  useEffect(() => { load(); }, []);
  if (groups === undefined) return null;
  if (!groups) return <Auth onDone={load} />;
  const admin = groups.includes('ADMIN');
  return <BrowserRouter>
    <nav className="flex flex-wrap gap-4 bg-navy p-4 text-white">
      <b className="mr-auto">WarmConnect</b>
      <NavLink to="/">Marketplace</NavLink><NavLink to="/donate">Donate</NavLink>
      {admin && <NavLink to="/admin">Admin</NavLink>}
      <button className="cursor-pointer" onClick={() => { aws.signOut(); setGroups(null); }}>Sign out</button>
    </nav>
    <main className="mx-auto max-w-5xl p-4">
      <Routes>
        <Route path="/" element={<List key="market" canClaim={groups.some(g => g === 'NGO' || g === 'VOLUNTEER')} />} />
        <Route path="/donate" element={<Donate />} />
        <Route path="/admin" element={admin ? <List key="admin" admin /> : <Navigate to="/" />} />
      </Routes>
    </main>
  </BrowserRouter>;
}
createRoot(document.getElementById('root')!).render(<App />);

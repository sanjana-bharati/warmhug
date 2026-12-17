import { FormEvent, useEffect, useState } from 'react';
import { api, upload } from './aws';
const CATEGORIES = ['Jackets', 'Sweaters', 'Blankets', 'Shoes', 'Socks', 'Caps', 'Other'];
const EMPTY = { name: '', category: 'Jackets', size: '', condition: 'Good', city: '', description: '', quantity: 1 };

export function Donate() {
  const [f, setF] = useState(EMPTY), [key, setKey] = useState(''), [msg, setMsg] = useState(''), [busy, setBusy] = useState(false);
  const set = (k: string) => (e: { target: { value: string } }) => setF(p => ({ ...p, [k]: e.target.value }));
  async function pick(file?: File) {
    if (!file) return;
    setBusy(true); setKey(''); setMsg('Uploading…');
    try {
      const k = await upload(file); setKey(k); setMsg('AI is looking at your photo…');
      const ai = await api('/ai/recognize-clothing', { imageKey: k });
      setF(p => ({ ...p, name: ai.itemName ?? p.name, category: CATEGORIES.includes(ai.category) ? ai.category : 'Other', description: ai.description ?? p.description }));
      setMsg(`AI filled this in (${ai.confidence} confidence). Please check it.`);
    } catch (x: any) { setMsg(x.message); }
    setBusy(false);
  }
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true);
    try { await api('/donations', { ...f, quantity: Number(f.quantity), imageKey: key }); setF(EMPTY); setKey(''); setMsg('Sent for admin approval. Thank you!'); }
    catch (x: any) { setMsg(x.message); }
    setBusy(false);
  }
  return <form onSubmit={submit} className="box mx-auto max-w-lg space-y-3">
    <h2 className="text-xl font-bold">Donate an item</h2>
    <input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={e => pick(e.target.files?.[0])} />
    {msg && <p role="status" className="text-sm text-warm">{msg}</p>}
    <input required placeholder="Item name" value={f.name} onChange={set('name')} />
    <select value={f.category} onChange={set('category')}>{CATEGORIES.map(c => <option key={c}>{c}</option>)}</select>
    <input required placeholder="Size (S, M, L, Free)" value={f.size} onChange={set('size')} />
    <select value={f.condition} onChange={set('condition')}><option>New</option><option>Like New</option><option>Good</option></select>
    <input required type="number" min="1" max="500" value={f.quantity} onChange={set('quantity')} />
    <input required placeholder="City" value={f.city} onChange={set('city')} />
    <textarea required placeholder="Description" value={f.description} onChange={set('description')} />
    <button className="btn" disabled={busy || !key}>Submit donation</button>
  </form>;
}

export function List({ admin, canClaim }: { admin?: boolean; canClaim?: boolean }) {
  const [items, setItems] = useState<any[]>(), [msg, setMsg] = useState(''), [cursor, setCursor] = useState('');
  const load = (next = '') => api(admin ? '/admin/pending-donations' : `/donations${next ? `?cursor=${next}` : ''}`)
    .then(d => { setItems(p => next ? [...(p ?? []), ...d.items] : d.items); setCursor(d.cursor ?? ''); })
    .catch(e => setMsg(e.message));
  useEffect(() => { load(); }, []);
  const act = async (path: string, body: object) => {
    setMsg('');
    try { await api(path, body); await load(); } catch (x: any) { setMsg(x.message); }
  };
  return <>
    <h2 className="mb-3 text-xl font-bold">{admin ? 'Waiting for approval' : 'Available donations'}</h2>
    {msg && <p role="alert" className="text-warm">{msg}</p>}
    {!items && !msg && <p>Loading…</p>}
    {items?.length === 0 && <p>Nothing here yet.</p>}
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{items?.map(d => <div key={d.id} className="box space-y-2">
      <img src={d.imageUrl} alt={d.name} className="h-48 w-full rounded-lg object-cover" />
      <b>{d.name}</b><p className="text-sm">{d.category}, size {d.size}, {d.condition}<br />{d.city}, {d.available} available</p>
      <p className="text-sm">{d.description}</p>
      {admin && <div className="flex gap-2">
        <button className="btn" onClick={() => act(`/donations/${d.id}/approve`, { approve: true })}>Approve</button>
        <button className="underline" onClick={() => act(`/donations/${d.id}/approve`, { approve: false })}>Reject</button></div>}
      {canClaim && <button className="btn" onClick={() => act(`/donations/${d.id}/claim`, { quantity: 1 })}>Claim 1</button>}
    </div>)}</div>
    {cursor && <button className="btn mt-4" onClick={() => load(cursor)}>Load more</button>}
  </>;
}

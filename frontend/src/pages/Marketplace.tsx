import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Api } from '../api';
import { useAsync, useAuth } from '../hooks';
import { Garland, WinterScene } from '../decor';
import { Arrow, Box, Gift, Heart, MapPin, Search, Shield, Sparkle, Truck } from '../icons';
import { EmptyState, ErrorState, SkeletonGrid, Spinner, StatusBadge, TierBadge } from '../ui';
import { CATEGORIES, categoryLabel, type DonationCard } from '../types';

export default function Marketplace() {
  return (
    <>
      <Hero />
      <HowItWorks />
      <Browse />
    </>
  );
}

function Hero() {
  const { data: impact } = useAsync(() => Api.impact(), []);
  const stats = impact && [
    { label: 'Essentials distributed', value: impact.essentialsDistributed },
    { label: 'People & NGOs helped', value: impact.recipientsHelped },
    { label: 'Volunteer deliveries', value: impact.volunteerDeliveries },
  ];
  return (
    <section className="relative -mx-4 -mt-4 overflow-hidden rounded-[2.25rem] sm:mx-0" aria-labelledby="hero-title">
      <WinterScene className="absolute inset-0 h-full w-full" />
      <Garland className="absolute inset-x-0 top-0 h-14 w-full sm:h-20" />
      <div className="absolute inset-0 bg-gradient-to-b from-white/10 via-transparent to-white/40" />
      <div className="relative grid gap-8 px-5 pb-10 pt-20 sm:px-10 sm:pt-28 lg:grid-cols-[1.25fr_0.9fr] lg:items-end lg:pb-14">
        <div className="rise glass-strong p-7 sm:p-10">
          <p className="eyebrow flex items-center gap-2"><Sparkle size={14} /> Community winter clothing</p>
          <h1 id="hero-title" className="mt-4 font-display text-5xl leading-[1.05] text-evergreen sm:text-6xl">
            Share Warmth.<br /><span className="text-cranberry">Spread Hope.</span>
          </h1>
          <p className="mt-5 max-w-xl text-[17px] leading-relaxed text-ink/80">
            WarmHug connects people with winter clothing to give with the NGOs, families and neighbours who need it, and with volunteers who carry it the last mile. Always free for those who receive.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link to="/donate" className="btn-primary !min-h-12 !px-6 text-[15px]"><Gift /> Donate now</Link>
            <a href="#browse" className="btn-glass !min-h-12 !px-6 text-[15px]">Browse donations <Arrow /></a>
          </div>
        </div>
        <div className="rise grid grid-cols-3 gap-2 sm:gap-3 lg:grid-cols-1" style={{ animationDelay: '120ms' }}>
          {(stats ?? [{ label: 'Essentials distributed', value: null }, { label: 'People & NGOs helped', value: null }, { label: 'Volunteer deliveries', value: null }]).map(s => (
            <div key={s.label} className="glass p-4 sm:p-5">
              <div className="font-display text-2xl text-evergreen sm:text-4xl">{s.value === null ? <span className="shimmer inline-block h-8 w-14 rounded-lg" /> : s.value.toLocaleString()}</div>
              <div className="mt-1 text-[11px] font-semibold uppercase tracking-wider text-mist sm:text-xs">{s.label}</div>
            </div>
          ))}
          <p className="col-span-3 px-1 text-[11px] text-evergreen/70 lg:col-span-1">Counted only from completed, confirmed handovers.</p>
        </div>
      </div>
    </section>
  );
}

function HowItWorks() {
  const steps = [
    { icon: <Gift />, title: 'Donors share', body: 'Snap a photo. Our AI suggests the details; you check and edit them before anything is listed.' },
    { icon: <Shield />, title: 'Needs are verified', body: 'NGOs and individuals are verified with AI-assisted checks and human review, so help reaches real people.' },
    { icon: <Heart />, title: 'Fair matching', body: 'Urgency, fit, waiting time and recent support decide who receives limited stock. Every decision is explained.' },
    { icon: <Truck />, title: 'Warm handover', body: 'Drop-off, pickup or a verified volunteer. A private handover code confirms it arrived.' },
  ];
  return (
    <section className="mt-[var(--space-section)]" aria-labelledby="how-title">
      <div className="mb-8 text-center">
        <p className="eyebrow">How WarmHug works</p>
        <h2 id="how-title" className="section-title mt-2">From your cupboard to someone's winter</h2>
      </div>
      <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {steps.map((s, i) => (
          <li key={s.title} className="glass relative p-6">
            <span className="absolute right-5 top-4 font-display text-4xl text-gold/70">{i + 1}</span>
            <span className="grid size-11 place-items-center rounded-2xl bg-evergreen text-gold shadow-lg">{s.icon}</span>
            <h3 className="mt-4 font-display text-xl text-evergreen">{s.title}</h3>
            <p className="mt-2 text-sm leading-relaxed text-mist">{s.body}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Browse() {
  const [category, setCategory] = useState('All');
  const [q, setQ] = useState('');
  const [city, setCity] = useState('');
  const [applied, setApplied] = useState({ q: '', city: '' });
  const [items, setItems] = useState<DonationCard[]>();
  const [cursor, setCursor] = useState<string>();
  const [error, setError] = useState('');
  const [more, setMore] = useState(false);

  const load = async (next?: string) => {
    setError('');
    if (next) setMore(true); else setItems(undefined);
    try {
      const res = await Api.marketplace({ category: category === 'All' ? undefined : category, q: applied.q || undefined, city: applied.city || undefined, cursor: next });
      setItems(prev => (next ? [...(prev ?? []), ...res.items] : res.items));
      setCursor(res.cursor);
    } catch (e: any) { setError(e.message); if (!next) setItems([]); }
    setMore(false);
  };
  useEffect(() => { load(); }, [category, applied]);
  const submit = (e: FormEvent) => { e.preventDefault(); setApplied({ q: q.trim(), city: city.trim() }); };

  return (
    <section id="browse" className="mt-[var(--space-section)] scroll-mt-28" aria-labelledby="browse-title">
      <div className="mb-6 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow">Marketplace</p>
          <h2 id="browse-title" className="section-title mt-2">Available donations</h2>
        </div>
        <p className="max-w-sm text-sm text-mist">Verified NGOs and individuals request what they need; WarmHug allocates stock fairly. No first-come grabbing.</p>
      </div>

      <form onSubmit={submit} className="glass mb-4 grid gap-2 p-2 sm:grid-cols-[1fr_0.6fr_auto]" role="search">
        <label className="relative">
          <span className="sr-only">Search donations</span>
          <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-mist" />
          <input className="input !border-transparent !bg-white/70 pl-10" placeholder="Search jackets, blankets, colours…" value={q} onChange={e => setQ(e.target.value)} />
        </label>
        <label className="relative">
          <span className="sr-only">City</span>
          <MapPin className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-mist" />
          <input className="input !border-transparent !bg-white/70 pl-10" placeholder="City" value={city} onChange={e => setCity(e.target.value)} />
        </label>
        <button className="btn-primary">Search</button>
      </form>
      <div className="mb-6 flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Filter by category">
        {['All', ...CATEGORIES].map(c => (
          <button key={c} type="button" className="chip shrink-0" aria-pressed={category === c} onClick={() => setCategory(c)}>{c === 'All' ? 'All items' : categoryLabel(c)}</button>
        ))}
      </div>

      {error && <div className="mb-5"><ErrorState message={error} retry={() => load()} /></div>}
      {!items && !error && <SkeletonGrid />}
      {items?.length === 0 && !error && (
        <EmptyState icon={<Box size={26} />} title="Nothing here yet"
          body={category !== 'All' || applied.q || applied.city ? 'No donations match these filters. Try another category or city.' : 'Be the first to share something warm this season.'}
          action={<Link to="/donate" className="btn-primary">Donate an item</Link>} />
      )}
      {items && items.length > 0 && (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((d, i) => <DonationTile key={d.id} d={d} index={i} />)}
        </div>
      )}
      {cursor && items && items.length > 0 && (
        <div className="mt-8 text-center"><button className="btn-glass" onClick={() => load(cursor)} disabled={more}>{more && <Spinner />}Load more</button></div>
      )}
    </section>
  );
}

function DonationTile({ d, index }: { d: DonationCard; index: number }) {
  const { status, profile } = useAuth();
  const navigate = useNavigate();
  const canRequest = profile && ['NGO', 'INDIVIDUAL'].includes(profile.role) && profile.verificationStatus === 'VERIFIED';
  const requestThis = () => navigate(`/requests/new?${new URLSearchParams({ category: d.category, size: d.size, city: d.city })}`);
  return (
    <article className="rise glass group flex flex-col overflow-hidden p-2.5 transition duration-300 hover:-translate-y-1 hover:shadow-[var(--shadow-float)]" style={{ animationDelay: `${Math.min(index, 8) * 50}ms` }}>
      <div className="relative aspect-[4/3] overflow-hidden rounded-[1.35rem] bg-ice">
        {d.imageUrl ? <img src={d.imageUrl} alt={d.name} loading="lazy" className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.04]" /> : <div className="grid h-full place-items-center text-pine"><Box size={32} /></div>}
        <div className="absolute left-3 top-3 flex gap-1.5"><StatusBadge status={d.status} />{d.donorTrust === 'TRUSTED' && <TierBadge tier="TRUSTED" />}</div>
        <span className="absolute bottom-3 right-3 rounded-full bg-evergreen/85 px-3 py-1 text-xs font-semibold text-snow backdrop-blur">{d.available} of {d.quantity} available</span>
      </div>
      <div className="flex flex-1 flex-col px-2.5 pb-2 pt-4">
        <p className="text-xs font-semibold uppercase tracking-wider text-pine">{categoryLabel(d.category)}</p>
        <h3 className="mt-1 font-display text-xl leading-tight text-evergreen">{d.name}</h3>
        <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5 text-sm">
          <div><dt className="sr-only">Size</dt><dd><span className="text-mist">Size</span> <b className="text-ink">{d.size}</b></dd></div>
          <div><dt className="sr-only">Condition</dt><dd><span className="text-mist">Condition</span> <b className="text-ink">{d.condition}</b></dd></div>
          <div className="col-span-2 flex items-center gap-1.5 text-mist"><MapPin size={15} /><dd>{d.city}</dd></div>
          <div className="col-span-2 flex items-center gap-1.5 text-mist">{d.fulfilment === 'VOLUNTEER_PICKUP' ? <Truck size={15} /> : <Box size={15} />}<dd>{d.fulfilment === 'VOLUNTEER_PICKUP' ? 'Volunteer pickup' : 'Donor drop-off or collection'}{d.availabilityNote ? ` · ${d.availabilityNote}` : ''}</dd></div>
        </dl>
        <p className="mt-3 line-clamp-2 text-sm text-ink/75">{d.description}</p>
        <div className="mt-auto pt-4">
          {canRequest && <button className="btn-primary w-full" onClick={requestThis}>Request this item</button>}
          {status !== 'signedIn' && <Link to="/signup" className="btn-glass w-full">Join to request</Link>}
          {status === 'signedIn' && profile && !canRequest && ['NGO', 'INDIVIDUAL'].includes(profile.role) && <Link to="/verification" className="btn-glass w-full">Verify to request</Link>}
        </div>
      </div>
    </article>
  );
}

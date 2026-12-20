/** Winter atmosphere: original illustrations and CSS-only motion. Nothing here intercepts clicks. */
import { memo, useEffect, useState } from 'react';

const prefersReduced = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const lowPower = () => {
  const n = navigator as Navigator & { connection?: { saveData?: boolean }; deviceMemory?: number };
  return Boolean(n.connection?.saveData) || (n.hardwareConcurrency ?? 8) <= 4 || (n.deviceMemory ?? 8) <= 4;
};

/** User-controllable snow preference, remembered in this browser. */
export function useSnowPreference() {
  const [on, setOn] = useState(() => {
    try { return localStorage.getItem('warmhug:snow') !== 'off'; } catch { return true; }
  });
  useEffect(() => { try { localStorage.setItem('warmhug:snow', on ? 'on' : 'off'); } catch { /* storage unavailable */ } }, [on]);
  return [on, setOn] as const;
}

/** Fixed, pointer-transparent snow layer. Flakes are generated once; animation is pure CSS. */
export const Snowfall = memo(function Snowfall({ enabled }: { enabled: boolean }) {
  const [flakes] = useState(() => {
    if (prefersReduced()) return [];
    const count = lowPower() || window.innerWidth < 640 ? 18 : 42;
    return Array.from({ length: count }, (_, i) => ({
      key: i, left: Math.random() * 100, size: 2 + Math.random() * 4, duration: 11 + Math.random() * 14,
      delay: -Math.random() * 25, drift: (Math.random() - 0.5) * 80, opacity: 0.45 + Math.random() * 0.5,
    }));
  });
  if (!enabled || !flakes.length) return null;
  return (
    <div className="snowfall" aria-hidden="true">
      {flakes.map(f => (
        <span key={f.key} className="flake" style={{ left: `${f.left}%`, width: f.size, height: f.size, opacity: f.opacity,
          animationDuration: `${f.duration}s`, animationDelay: `${f.delay}s`, ['--drift' as string]: `${f.drift}px` }} />
      ))}
    </div>
  );
});

export const Aurora = memo(function Aurora() {
  return (
    <div className="aurora" aria-hidden="true">
      <span style={{ width: 520, height: 520, left: '-8%', top: '8%', background: 'radial-gradient(circle, #c9d3f5, transparent 70%)' }} />
      <span style={{ width: 460, height: 460, right: '-6%', top: '30%', background: 'radial-gradient(circle, #dceeff, transparent 70%)', animationDelay: '-8s' }} />
      <span style={{ width: 380, height: 380, left: '40%', bottom: '-10%', background: 'radial-gradient(circle, rgba(232,201,139,0.55), transparent 70%)', animationDelay: '-14s' }} />
    </div>
  );
});

export function Logo({ className = '', light = false }: { className?: string; light?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <svg width="34" height="34" viewBox="0 0 64 64" aria-hidden="true">
        <defs><linearGradient id="lg-heart" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#C25B69" /><stop offset="1" stopColor="#A94352" /></linearGradient></defs>
        <rect width="64" height="64" rx="18" fill="#174B3A" />
        <path d="M32 50S14 39 14 26.5C14 20.7 18.4 16 24 16c3.5 0 6.4 1.8 8 4.6 1.6-2.8 4.5-4.6 8-4.6 5.6 0 10 4.7 10 10.5C50 39 32 50 32 50z" fill="url(#lg-heart)" />
        <g stroke="#F8FBFF" strokeWidth="2.2" strokeLinecap="round"><path d="M32 24v14M26 31h12M27.8 26.8l8.4 8.4M36.2 26.8l-8.4 8.4" /></g>
        <circle cx="49" cy="15" r="3" fill="#E8C98B" />
      </svg>
      <span className={`font-display text-[1.4rem] font-semibold tracking-tight ${light ? 'text-snow' : 'text-evergreen'}`}>Warm<span className="text-cranberry">Hug</span></span>
    </span>
  );
}

/** A gentle string of lights. Colours are restrained: gold, ice, pine and a little cranberry. */
export function Garland({ className = '' }: { className?: string }) {
  const colours = ['#E8C98B', '#DCEEFF', '#E8C98B', '#A94352', '#E8C98B', '#9FD3B8'];
  const bulbs = Array.from({ length: 18 }, (_, i) => {
    const x = 20 + i * 54;
    const y = 18 + Math.sin((i / 17) * Math.PI) * 26;
    return { x, y, c: colours[i % colours.length], d: (i % 5) * 0.6 };
  });
  return (
    <svg className={className} viewBox="0 0 960 70" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 14 Q480 74 960 14" fill="none" stroke="rgba(23,75,58,0.35)" strokeWidth="1.5" />
      {bulbs.map((b, i) => (
        <g key={i}>
          <circle cx={b.x} cy={b.y + 6} r="9" fill={b.c} opacity="0.25" className="bulb" style={{ animationDelay: `${b.d}s` }} />
          <circle cx={b.x} cy={b.y + 6} r="4" fill={b.c} className="bulb" style={{ animationDelay: `${b.d}s` }} />
        </g>
      ))}
    </svg>
  );
}

function Pine({ x, y, s = 1, tone = '#174B3A' }: { x: number; y: number; s?: number; tone?: string }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <rect x="-3" y="58" width="6" height="12" fill="#5b4636" />
      <path d="M0 0 L22 30 H12 L30 52 H16 L34 62 H-34 L-16 52 H-30 L-12 30 H-22 Z" fill={tone} />
      <path d="M0 0 L9 12 Q0 16 -9 12 Z M-12 30 Q0 36 12 30 L16 36 Q0 42 -16 36 Z M-16 52 Q0 58 16 52 L22 57 Q0 63 -22 57 Z" fill="#F8FBFF" opacity="0.9" />
    </g>
  );
}

function Cottage({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <rect x="0" y="26" width="64" height="42" rx="3" fill="#F3E6D3" />
      <path d="M-8 30 L32 0 L72 30 Z" fill="#A94352" />
      <path d="M-8 30 L32 0 L72 30 Q32 18 -8 30 Z" fill="#F8FBFF" />
      <rect x="10" y="38" width="14" height="14" rx="2" fill="#E8C98B" />
      <rect x="40" y="38" width="14" height="14" rx="2" fill="#E8C98B" />
      <circle cx="17" cy="45" r="14" fill="#E8C98B" opacity="0.18" />
      <circle cx="47" cy="45" r="14" fill="#E8C98B" opacity="0.18" />
      <rect x="27" y="50" width="10" height="18" rx="2" fill="#174B3A" />
      <rect x="46" y="4" width="8" height="16" fill="#7a5d4a" />
    </g>
  );
}

/** Original snowy-town landscape used in the hero and auth screens. */
export const WinterScene = memo(function WinterScene({ className = '' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 1200 420" preserveAspectRatio="xMidYMax slice" role="img" aria-label="A snowy hillside village with pine trees and warmly lit cottages">
      <defs>
        <linearGradient id="ws-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#c9d3f5" /><stop offset="0.7" stopColor="#dceeff" /><stop offset="1" stopColor="#f8fbff" /></linearGradient>
        <linearGradient id="ws-hill1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffffff" /><stop offset="1" stopColor="#dceeff" /></linearGradient>
        <linearGradient id="ws-hill2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#f8fbff" /><stop offset="1" stopColor="#e6f0fb" /></linearGradient>
        <radialGradient id="ws-moon" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stopColor="#fff8e6" /><stop offset="0.35" stopColor="#f6e7c4" stopOpacity="0.9" /><stop offset="1" stopColor="#E8C98B" stopOpacity="0" /></radialGradient>
      </defs>
      <rect width="1200" height="420" fill="url(#ws-sky)" />
      <circle cx="930" cy="110" r="120" fill="url(#ws-moon)" />
      <circle cx="930" cy="110" r="34" fill="#fffaf0" />
      <path d="M0 250 Q200 170 420 230 T820 210 T1200 230 V420 H0Z" fill="#cfe0f3" opacity="0.7" />
      <g opacity="0.55">{[80, 150, 230, 980, 1060, 1130].map((x, i) => <Pine key={x} x={x} y={150 + (i % 2) * 18} s={0.8} tone="#477A65" />)}</g>
      <path d="M0 300 Q260 230 520 280 T1000 260 T1200 280 V420 H0Z" fill="url(#ws-hill2)" />
      <Cottage x={300} y={222} s={0.9} />
      <Cottage x={720} y={206} s={1.05} />
      <Pine x={440} y={196} s={1.15} />
      <Pine x={640} y={190} s={1.25} />
      <Pine x={880} y={196} s={1.1} />
      <Pine x={210} y={216} s={1} />
      <path d="M0 350 Q300 300 600 340 T1200 330 V420 H0Z" fill="url(#ws-hill1)" />
      <Pine x={60} y={278} s={1.4} />
      <Pine x={1110} y={270} s={1.5} />
      <g fill="#fff" opacity="0.9">{Array.from({ length: 26 }, (_, i) => <circle key={i} cx={(i * 47) % 1200} cy={30 + ((i * 73) % 180)} r={(i % 3) + 1} />)}</g>
    </svg>
  );
});

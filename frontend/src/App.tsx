import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { BrowserRouter, Routes, Route, NavLink, Navigate, Link, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth, useUnread } from './hooks';
import { Aurora, Logo, Snowfall, useSnowPreference } from './decor';
import { Bell, Close, Logout, Menu, Snowflake, User } from './icons';
import { Loading, Notice, ToastProvider } from './ui';
import { configured } from './aws';
import Marketplace from './pages/Marketplace';
import AuthPage from './pages/Auth';

const Onboarding = lazy(() => import('./pages/Onboarding'));
const VerificationPage = lazy(() => import('./pages/Verification'));
const Donate = lazy(() => import('./pages/Donate'));
const RequestNew = lazy(() => import('./pages/RequestNew'));
const Dashboard = lazy(() => import('./pages/Dashboard'));
const Admin = lazy(() => import('./pages/Admin'));
const Notifications = lazy(() => import('./pages/Notifications'));
const Account = lazy(() => import('./pages/Account'));

/** Signed in + has a profile (admins may skip the profile). Otherwise redirect appropriately. */
function Protected({ children, admin = false, allowNoProfile = false }: { children: ReactNode; admin?: boolean; allowNoProfile?: boolean }) {
  const { status, profile, isAdmin, error } = useAuth();
  const location = useLocation();
  if (status === 'loading') return <Loading />;
  if (status === 'signedOut') return <Navigate to="/signin" replace state={{ from: location.pathname }} />;
  if (error && !profile) return <Notice tone="error">{error}</Notice>;
  if (admin) return isAdmin ? <>{children}</> : <Navigate to="/" replace />;
  if (!profile && !allowNoProfile && !isAdmin) return <Navigate to="/onboarding" replace />;
  return <>{children}</>;
}

function NavItem({ to, children, onClick }: { to: string; children: ReactNode; onClick?: () => void }) {
  return (
    <NavLink to={to} end={to === '/'} onClick={onClick}
      className={({ isActive }) => `relative rounded-full px-3.5 py-2 text-sm font-semibold transition ${isActive ? 'bg-white/90 text-evergreen shadow-sm' : 'text-evergreen/80 hover:bg-white/60 hover:text-evergreen'}`}>
      {children}
    </NavLink>
  );
}

function Nav({ snow, setSnow }: { snow: boolean; setSnow: (v: boolean) => void }) {
  const { status, profile, isAdmin, signOut } = useAuth();
  const signedIn = status === 'signedIn';
  const { unread, refreshUnread } = useUnread(signedIn);
  const [open, setOpen] = useState(false);
  const location = useLocation();
  useEffect(() => { setOpen(false); refreshUnread(); }, [location.pathname, refreshUnread]);
  const canRequest = profile && ['NGO', 'INDIVIDUAL'].includes(profile.role);
  const links = (close?: () => void) => (
    <>
      <NavItem to="/" onClick={close}>Marketplace</NavItem>
      <NavItem to="/donate" onClick={close}>Donate</NavItem>
      {signedIn && profile && <NavItem to="/dashboard" onClick={close}>{profile?.role === 'VOLUNTEER' ? 'Deliveries' : 'Dashboard'}</NavItem>}
      {canRequest && <NavItem to="/requests/new" onClick={close}>Request help</NavItem>}
      {isAdmin && <NavItem to="/admin" onClick={close}>Admin</NavItem>}
    </>
  );
  return (
    <div className="sticky top-3 z-40 px-3">
      <nav aria-label="Main" className="glass-strong mx-auto flex max-w-6xl items-center gap-2 !rounded-full px-3 py-2 sm:px-4">
        <Link to="/" className="mr-2 shrink-0 rounded-full" aria-label="WarmHug home"><Logo /></Link>
        <div className="hidden flex-1 items-center gap-1 md:flex">{links()}</div>
        <div className="ml-auto flex items-center gap-1.5">
          <button className="btn-glass btn-sm !min-h-10 !px-2.5" onClick={() => setSnow(!snow)} aria-pressed={snow} aria-label={snow ? 'Turn snowfall off' : 'Turn snowfall on'} title="Snowfall">
            <Snowflake className={snow ? 'text-pine' : 'text-mist/60'} />
          </button>
          {signedIn ? (
            <>
              <Link to="/notifications" className="btn-glass btn-sm relative !min-h-10 !px-2.5" aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}>
                <Bell />{unread > 0 && <span className="absolute -right-0.5 -top-0.5 grid min-w-5 place-items-center rounded-full bg-cranberry px-1 text-[10px] font-bold text-white">{unread > 9 ? '9+' : unread}</span>}
              </Link>
              <Link to="/account" className="btn-glass btn-sm hidden !min-h-10 sm:inline-flex" aria-label="Account"><User /> <span className="max-w-28 truncate">{profile?.displayName ?? 'Account'}</span></Link>
              <button className="btn-glass btn-sm hidden !min-h-10 sm:inline-flex" onClick={signOut}><Logout /> Sign out</button>
            </>
          ) : (
            <>
              <Link to="/signin" className="btn-glass btn-sm hidden !min-h-10 sm:inline-flex">Sign in</Link>
              <Link to="/signup" className="btn-primary btn-sm !min-h-10 whitespace-nowrap">Join<span className="hidden sm:inline"> WarmHug</span></Link>
            </>
          )}
          <button className="btn-glass btn-sm !min-h-10 !px-2.5 md:hidden" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls="mobile-nav" aria-label="Menu">{open ? <Close /> : <Menu />}</button>
        </div>
      </nav>
      {open && (
        <div id="mobile-nav" className="rise glass-strong mx-auto mt-2 flex max-w-6xl flex-col gap-1 !bg-white/95 p-3 md:hidden">
          {links(() => setOpen(false))}
          {signedIn ? (
            <>
              <NavItem to="/account" onClick={() => setOpen(false)}>Account</NavItem>
              <button className="rounded-full px-3.5 py-2 text-left text-sm font-semibold text-cranberry hover:bg-white/60" onClick={signOut}>Sign out</button>
            </>
          ) : <NavItem to="/signin" onClick={() => setOpen(false)}>Sign in</NavItem>}
        </div>
      )}
    </div>
  );
}

function Footer() {
  return (
    <footer className="relative z-10 mt-20 border-t border-white/70 bg-white/40 backdrop-blur-xl">
      <div className="mx-auto grid max-w-6xl gap-8 px-5 py-10 sm:grid-cols-3">
        <div>
          <Logo />
          <p className="mt-3 text-sm text-mist">Share Warmth. Spread Hope. Donated clothing is always free for the people who receive it.</p>
        </div>
        <div className="text-sm">
          <p className="font-semibold text-evergreen">Explore</p>
          <ul className="mt-2 space-y-1.5 text-mist">
            <li><Link className="hover:text-evergreen" to="/">Marketplace</Link></li>
            <li><Link className="hover:text-evergreen" to="/donate">Donate winter clothing</Link></li>
            <li><Link className="hover:text-evergreen" to="/signup">Join as an NGO, volunteer or recipient</Link></li>
          </ul>
        </div>
        <div className="text-sm text-mist">
          <p className="font-semibold text-evergreen">Our promise</p>
          <p className="mt-2">Verification is AI-assisted and reviewed by people. Addresses and phone numbers are shared only with the people doing a handover.</p>
        </div>
      </div>
      <p className="pb-6 text-center text-xs text-mist">© {new Date().getFullYear()} WarmHug</p>
    </footer>
  );
}

function Shell() {
  const [snow, setSnow] = useSnowPreference();
  const { status, profile, isAdmin } = useAuth();
  const location = useLocation();
  // New accounts are guided to choose a role and complete their profile.
  const needsOnboarding = status === 'signedIn' && !profile && !isAdmin && !['/onboarding', '/', '/signin', '/signup'].includes(location.pathname);
  useEffect(() => { window.scrollTo(0, 0); }, [location.pathname]);
  return (
    <>
      <Aurora />
      <Snowfall enabled={snow} />
      <a href="#main" className="sr-only z-50 rounded-full bg-white px-4 py-2 focus:not-sr-only focus:fixed focus:left-3 focus:top-3">Skip to content</a>
      <Nav snow={snow} setSnow={setSnow} />
      {!configured && <div className="mx-auto mt-4 max-w-6xl px-4"><Notice tone="warning">WarmHug is not connected to a backend. Copy <code>.env.example</code> to <code>.env.local</code> and fill in your stack outputs.</Notice></div>}
      <main id="main" className="relative z-10 mx-auto max-w-6xl px-4 pt-8 sm:px-6">
        {needsOnboarding ? <Navigate to="/onboarding" replace /> : (
          <Suspense fallback={<Loading />}>
            <Routes>
              <Route path="/" element={<Marketplace />} />
              <Route path="/signin" element={<AuthPage mode="in" />} />
              <Route path="/signup" element={<AuthPage mode="up" />} />
              <Route path="/onboarding" element={<Protected allowNoProfile><Onboarding /></Protected>} />
              <Route path="/verification" element={<Protected><VerificationPage /></Protected>} />
              <Route path="/donate" element={<Protected><Donate /></Protected>} />
              <Route path="/requests/new" element={<Protected><RequestNew /></Protected>} />
              <Route path="/dashboard" element={<Protected><Dashboard /></Protected>} />
              <Route path="/notifications" element={<Protected allowNoProfile><Notifications /></Protected>} />
              <Route path="/account" element={<Protected allowNoProfile><Account /></Protected>} />
              <Route path="/admin" element={<Protected admin><Admin /></Protected>} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        )}
      </main>
      <Footer />
    </>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <Shell />
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}

import { HashRouter, Link, NavLink, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider, useAuth } from './lib/auth'
import { useEffect } from 'react'
import { scheduleMonthlyCheck } from './lib/notify'
import { isConfigured } from './lib/supabase'
import { PrefsProvider, t, uiLocale } from './lib/prefs'
import { useTrackHistory } from './lib/backnav'
import ErrorNote from './components/ErrorNote'
import Icon, { type IconName } from './components/Icon'
import Mark from './components/Mark'
import Toaster from './components/Toaster'
import { Avatar } from './components/ui'
import Admins from './pages/Admins'
import Bills from './pages/Bills'
import BuildingDetail from './pages/BuildingDetail'
import Buildings from './pages/Buildings'
import Expenses from './pages/Expenses'
import Home from './pages/Home'
import Login from './pages/Login'
import Reports from './pages/Reports'
import Receipt from './pages/Receipt'
import RecordPayment from './pages/RecordPayment'
import Settings from './pages/Settings'
import MoveIn from './pages/MoveIn'
import MoveOut from './pages/MoveOut'
import RenterDetail from './pages/RenterDetail'
import Renters from './pages/Renters'

export default function App() {
  if (!isConfigured) {
    return (
      <div className="center-page">
        <div className="card narrow stack">
          <h1>Setup needed</h1>
          <p>
            Copy <code>web/.env.example</code> to <code>web/.env</code> and fill in your Supabase URL and key, then restart. See the
            README for step-by-step instructions.
          </p>
        </div>
      </div>
    )
  }
  return (
    <AuthProvider>
      <PrefsProvider>
        <HashRouter>
          <Shell />
        </HashRouter>
      </PrefsProvider>
    </AuthProvider>
  )
}

function Shell() {
  useTrackHistory()
  const { session, profile, loading, error, retry, signOut } = useAuth()
  const ready = Boolean(session && profile?.active)
  useEffect(() => {
    if (ready) scheduleMonthlyCheck()
  }, [ready])
  if (loading)
    return (
      <div className="center-page">
        <div className="stack" style={{ justifyItems: 'center' }} role="status">
          <Mark size={64} />
          <span className="muted">{t('Opening your rentals…')}</span>
        </div>
      </div>
    )
  if (error) {
    return (
      <div className="center-page">
        <div className="card narrow stack">
          <h1>Could not open your rentals</h1>
          <ErrorNote>{error}</ErrorNote>
          <div className="actions">
            <button onClick={retry}>Try again</button>
            <button className="secondary" onClick={signOut}>
              Log out
            </button>
          </div>
        </div>
      </div>
    )
  }
  if (!session) return <Login />
  if (!profile || !profile.active) {
    return (
      <div className="center-page">
        <div className="card narrow stack">
          <h1>No access yet</h1>
          <p>This login is not on the list of admins, or has been blocked. Ask the master admin to add you, then log in again.</p>
          <button onClick={signOut}>Log out</button>
        </div>
      </div>
    )
  }
  const name = profile.full_name || profile.email
  return (
    <div className="app">
      <a className="skip" href="#content" onClick={(e) => { e.preventDefault(); document.getElementById('content')?.focus() }}>
        {t('Skip to the page')}
      </a>
      <aside className="sidebar">
        <Link to="/" className="brand">
          <Mark />
          <span>
            Rentals<small>{t('Property manager')}</small>
          </span>
        </Link>
        <nav aria-label={t('Menu')}>
          {NAV.map(([to, label, icon]) => (
            <NavLink key={to} to={to} end={to === '/'}>
              <Icon name={icon} /> {t(label)}
            </NavLink>
          ))}
          <span className="nav-label" aria-hidden="true" />
          <NavLink to="/admins">
            <Icon name="shield" /> {t('Admins')}
          </NavLink>
          <NavLink to="/settings">
            <Icon name="settings" /> {t('Settings')}
          </NavLink>
        </nav>
        <div className="sidebar-foot">
          <Avatar name={name} size={36} />
          <div className="grow">
            <strong className="ellipsis">{name}</strong>
            <span className="muted small">{t(profile.role === 'master_admin' ? 'Master admin' : 'Admin')}</span>
          </div>
          <button className="link icon-btn" title={t('Log out')} aria-label={t('Log out')} onClick={signOut}>
            <Icon name="logout" size={18} />
          </button>
        </div>
      </aside>
      <header className="mobile-top">
        <Link to="/" className="brand">
          <Mark size={34} />
          Rentals
        </Link>
        <Link to="/settings" aria-label={t('Settings')} style={{ padding: 5, margin: -5 }}>
          <Avatar name={name} size={34} />
        </Link>
      </header>
      <nav className="bottom-nav" aria-label={t('Menu')}>
        {MOBILE_NAV.map(([to, label, icon]) => (
          <NavLink key={to} to={to} end={to === '/'}>
            <span className="pill">
              <Icon name={icon} size={22} />
            </span>
            {t(label)}
          </NavLink>
        ))}
      </nav>
      <div className="content">
        <div className="topline">
          <span className="row" style={{ gap: 8 }}>
            <Icon name="calendar" size={16} />
            {new Date().toLocaleDateString(uiLocale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
          </span>
        </div>
      <main id="content" tabIndex={-1} style={{ outline: 'none' }}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/bills" element={<Bills />} />
          <Route path="/payments/new" element={<RecordPayment />} />
          <Route path="/receipts/:id" element={<Receipt />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/more" element={<Settings />} />
          <Route path="/expenses" element={<Expenses />} />
          <Route path="/reports" element={<Reports />} />
          <Route path="/buildings" element={<Buildings />} />
          <Route path="/buildings/:id" element={<BuildingDetail />} />
          <Route path="/flats/:flatId/move-in" element={<MoveIn />} />
          <Route path="/tenancies/:tenancyId/move-out" element={<MoveOut />} />
          <Route path="/renters" element={<Renters />} />
          <Route path="/renters/:id" element={<RenterDetail />} />
          <Route path="/admins" element={<Admins />} />
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
      </main>
      </div>
      <Toaster />
    </div>
  )
}

const NAV: [string, string, IconName][] = [
  ['/', 'Home', 'home'],
  ['/bills', 'Bills', 'receipt'],
  ['/buildings', 'Buildings', 'building'],
  ['/renters', 'Renters', 'users'],
  ['/expenses', 'Expenses', 'wallet'],
  ['/reports', 'Reports', 'chart'],
]
const MOBILE_NAV: [string, string, IconName][] = [
  ['/', 'Home', 'home'],
  ['/bills', 'Bills', 'receipt'],
  ['/buildings', 'Buildings', 'building'],
  ['/renters', 'Renters', 'users'],
  ['/more', 'More', 'grid'],
]

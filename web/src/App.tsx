import { HashRouter, NavLink, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider, useAuth } from './lib/auth'
import { useEffect } from 'react'
import { scheduleMonthlyCheck } from './lib/notify'
import { isConfigured } from './lib/supabase'
import Admins from './pages/Admins'
import Bills from './pages/Bills'
import BuildingDetail from './pages/BuildingDetail'
import Buildings from './pages/Buildings'
import Expenses from './pages/Expenses'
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
        <div className="card narrow">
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
      <HashRouter>
        <Shell />
      </HashRouter>
    </AuthProvider>
  )
}

function Shell() {
  const { session, profile, loading, error, retry, signOut } = useAuth()
  const ready = Boolean(session && profile?.active)
  useEffect(() => {
    if (ready) scheduleMonthlyCheck()
  }, [ready])
  if (loading) return <div className="center-page muted">Loading…</div>
  if (error) {
    return (
      <div className="center-page">
        <div className="card narrow">
          <h1>Something went wrong</h1>
          <p className="error">{error}</p>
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
        <div className="card narrow">
          <p>Your account does not have access. Ask the master admin.</p>
          <button onClick={signOut}>Log out</button>
        </div>
      </div>
    )
  }
  return (
    <>
      <header className="topbar">
        <strong className="brand">Rentals</strong>
        <nav>
          <NavLink to="/bills">Bills</NavLink>
          <NavLink to="/buildings">Buildings</NavLink>
          <NavLink to="/renters">Renters</NavLink>
          <NavLink to="/expenses">Expenses</NavLink>
          <NavLink to="/reports">Reports</NavLink>
          <NavLink to="/settings">More</NavLink>
        </nav>
      </header>
      <main>
        <Routes>
          <Route path="/" element={<Navigate to="/bills" />} />
          <Route path="/bills" element={<Bills />} />
          <Route path="/payments/new" element={<RecordPayment />} />
          <Route path="/receipts/:id" element={<Receipt />} />
          <Route path="/settings" element={<Settings />} />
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
    </>
  )
}

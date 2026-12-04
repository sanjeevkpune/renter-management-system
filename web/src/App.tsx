import { HashRouter, NavLink, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider, useAuth } from './lib/auth'
import { isConfigured } from './lib/supabase'
import Admins from './pages/Admins'
import BuildingDetail from './pages/BuildingDetail'
import Buildings from './pages/Buildings'
import Login from './pages/Login'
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
  const { session, profile, loading, signOut } = useAuth()
  if (loading) return <div className="center-page muted">Loading…</div>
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
          <NavLink to="/buildings">Buildings</NavLink>
          <NavLink to="/renters">Renters</NavLink>
          <NavLink to="/admins">Admins</NavLink>
        </nav>
        <button className="link" onClick={signOut}>
          Log out
        </button>
      </header>
      <main>
        <Routes>
          <Route path="/" element={<Navigate to="/buildings" />} />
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

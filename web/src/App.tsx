import { HashRouter, NavLink, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider, useAuth } from './lib/auth'
import { isConfigured } from './lib/supabase'
import Admins from './pages/Admins'
import Home from './pages/Home'
import Login from './pages/Login'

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
        <strong>Rentals</strong>
        <nav>
          <NavLink to="/" end>
            Home
          </NavLink>
          <NavLink to="/admins">Admins</NavLink>
        </nav>
        <button className="link" onClick={signOut}>
          Log out
        </button>
      </header>
      <main>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/admins" element={<Admins />} />
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
      </main>
    </>
  )
}

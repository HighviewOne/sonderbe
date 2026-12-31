import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../../hooks/useAuth'
import { ThemeToggle } from './ThemeToggle'

export function Header() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const { user, profile, signOut, isAdmin, isInvestor } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()

  const isHomePage = location.pathname === '/'
  const isPortalPage = location.pathname.startsWith('/portal')
  const isAdminPage = location.pathname.startsWith('/admin')
  const isInvestorPage = location.pathname.startsWith('/investor')

  const handleSignOut = async () => {
    // Leave the protected page first. Otherwise the route guard sends us to /login
    // remembering this page, and whoever signs in next lands here (a homeowner after
    // a professional ends up on the subscribe paywall).
    navigate('/', { replace: true })
    setMobileMenuOpen(false)
    await signOut()
  }

  return (
    <header className="header">
      <nav className="nav">
        <Link to="/" className="logo">Sonder<span>Be</span></Link>
        <ul className={`nav-links ${mobileMenuOpen ? 'active' : ''}`}>
          {isHomePage && (
            <>
              <li><Link to="/#steps" onClick={() => setMobileMenuOpen(false)}>Get Started</Link></li>
              <li><Link to="/#options" onClick={() => setMobileMenuOpen(false)}>Your Options</Link></li>
              <li><Link to="/#checklist" onClick={() => setMobileMenuOpen(false)}>Documents</Link></li>
              <li><Link to="/#resources" onClick={() => setMobileMenuOpen(false)}>Resources</Link></li>
              <li><Link to="/#faq" onClick={() => setMobileMenuOpen(false)}>FAQ</Link></li>
              <li><Link to="/#contact" onClick={() => setMobileMenuOpen(false)}>Contact</Link></li>
            </>
          )}
          {(isPortalPage || isAdminPage || isInvestorPage) && (
            <li><Link to="/" onClick={() => setMobileMenuOpen(false)}>Home</Link></li>
          )}
        </ul>
        <div className={`nav-auth ${mobileMenuOpen ? 'active' : ''}`}>
          {user ? (
            <>
              {isInvestor ? (
                !isInvestorPage && <Link to="/investor" className="nav-auth-link" onClick={() => setMobileMenuOpen(false)}>My Portal</Link>
              ) : (
                !isPortalPage && <Link to="/portal" className="nav-auth-link" onClick={() => setMobileMenuOpen(false)}>My Portal</Link>
              )}
              {isAdmin && !isAdminPage && (
                <Link to="/admin" className="nav-auth-link" onClick={() => setMobileMenuOpen(false)}>Admin</Link>
              )}
              <span className="user-name">{profile?.full_name || user.email}</span>
              <button onClick={handleSignOut} className="nav-link-button">
                Sign Out
              </button>
            </>
          ) : (
            <>
              <Link to="/login" className="nav-auth-link" onClick={() => setMobileMenuOpen(false)}>Login</Link>
              <Link to="/signup" className="btn btn-primary btn-small" onClick={() => setMobileMenuOpen(false)}>Sign Up</Link>
            </>
          )}
        </div>
        <ThemeToggle />
        <button
          className="mobile-menu-btn"
          onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
          aria-label="Toggle mobile menu"
          aria-expanded={mobileMenuOpen}
        >
          {mobileMenuOpen ? '\u2715' : '\u2630'}
        </button>
      </nav>
    </header>
  )
}

import { Link, useLocation } from 'react-router-dom'

// Shown for a moment while Supabase signs the user in from an email link, or, if the link was
// already used or has expired, tells them how to get a new one.
export function AuthLinkPage() {
  const { pathname } = useLocation()

  if (pathname.startsWith('/access_token=')) {
    return (
      <div className="loading-container">
        <div className="loading-spinner"></div>
        <p>Signing you in...</p>
      </div>
    )
  }

  return (
    <main className="auth-page">
      <div className="auth-form-container">
        <div className="auth-form success-message">
          <h2>This link no longer works</h2>
          <p>Email links work once and expire after a while. You can ask for a new password reset link, or sign in if your account is already set up.</p>
          <Link to="/forgot-password" className="btn btn-primary btn-full">
            Send a new reset link
          </Link>
          <p className="auth-switch"><Link to="/login">Sign in</Link></p>
        </div>
      </div>
    </main>
  )
}

import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../../hooks/useAuth'

export function ResetPasswordForm() {
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [success, setSuccess] = useState(false)
  const { updatePassword, user, loading: authLoading } = useAuth()
  const navigate = useNavigate()

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')

    if (password !== confirmPassword) {
      setError('Passwords do not match')
      return
    }

    if (password.length < 8) {
      setError('Password must be at least 8 characters')
      return
    }

    setLoading(true)

    const { error } = await updatePassword(password)

    if (error) {
      setError(error.message)
      setLoading(false)
    } else {
      setSuccess(true)
      setTimeout(() => {
        navigate('/portal')
      }, 2000)
    }
  }

  if (success) {
    return (
      <div className="auth-form-container">
        <div className="auth-form success-message">
          <h2>Password Updated</h2>
          <p>Your password has been successfully updated.</p>
          <p>Redirecting you to your portal...</p>
        </div>
      </div>
    )
  }

  // Opened without a working reset link (nobody is signed in), so there's no account to update
  if (!authLoading && !user) {
    return (
      <div className="auth-form-container">
        <div className="auth-form success-message">
          <h2>Reset link needed</h2>
          <p>To set a new password, open the link in your reset email. Links work once and expire after a while.</p>
          <Link to="/forgot-password" className="btn btn-primary btn-full">
            Send a new link
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="auth-form-container">
      <form className="auth-form" onSubmit={handleSubmit}>
        <h2>Set New Password</h2>
        <p className="auth-subtitle">Enter your new password below</p>

        {error && <div className="error-message">{error}</div>}

        <div className="form-group">
          <label htmlFor="password">New Password</label>
          <input
            type="password"
            id="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            placeholder="At least 8 characters"
            disabled={loading}
          />
        </div>

        <div className="form-group">
          <label htmlFor="confirmPassword">Confirm New Password</label>
          <input
            type="password"
            id="confirmPassword"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            required
            placeholder="Confirm your new password"
            disabled={loading}
          />
        </div>

        <button type="submit" className="btn btn-primary btn-full" disabled={loading}>
          {loading ? 'Updating...' : 'Update Password'}
        </button>
      </form>
    </div>
  )
}

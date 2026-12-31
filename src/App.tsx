import { useEffect } from 'react'
import type { MouseEvent } from 'react'
import { Routes, Route, useLocation } from 'react-router-dom'
import { Header, Footer, ProtectedRoute } from './components/layout'
import {
  HomePage,
  LoginPage,
  SignupPage,
  ForgotPasswordPage,
  ResetPasswordPage,
  PortalPage,
  AdminPage,
  InvestorPage,
  InvestorSubscribePage,
  AuthLinkPage
} from './pages'
import './App.css'

// Links in Supabase emails come back as "#access_token=..." or "#error=...", which HashRouter reads as a page name
const AUTH_LINK = /^\/(access_token|error|error_code|error_description)=/

// Links to a section, e.g. "/#faq". A plain href="#faq" doesn't work here: HashRouter reads it as a page name
function ScrollToSection() {
  const { hash, key } = useLocation()
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView()
  }, [hash, key])
  return null
}

// Not a normal in-page link, for the same reason
function skipToMain(e: MouseEvent) {
  e.preventDefault()
  const main = document.querySelector('main')
  main?.setAttribute('tabindex', '-1')
  main?.focus()
}

function App() {
  const { pathname } = useLocation()
  return (
    <>
      <a href="#main-content" className="skip-link" onClick={skipToMain}>Skip to main content</a>
      <ScrollToSection />
      <Header />
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/signup" element={<SignupPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route
          path="/portal/*"
          element={
            <ProtectedRoute>
              <PortalPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/*"
          element={
            <ProtectedRoute requireAdmin>
              <AdminPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/investor/subscribe"
          element={
            <ProtectedRoute>
              <InvestorSubscribePage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/investor/*"
          element={
            <ProtectedRoute requireInvestor>
              <InvestorPage />
            </ProtectedRoute>
          }
        />
        <Route path="*" element={AUTH_LINK.test(pathname) ? <AuthLinkPage /> : null} />
      </Routes>
      <Footer />
    </>
  )
}

export default App

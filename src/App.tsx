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

function App() {
  const { pathname } = useLocation()
  return (
    <>
      <a href="#main-content" className="skip-link">Skip to main content</a>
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

/**
 * LoginPage — email + password authentication form.
 *
 * On submit: POST /api/auth/login → store JWT + user in authStore → redirect to /dashboard
 * For MVP: if the auth route isn't ready yet, falls back to a demo bypass.
 */
import { useState }      from 'react'
import { useNavigate }   from 'react-router-dom'
import { useAuthStore }  from '@/store/authStore'
import apiClient         from '@/api/client'

export default function LoginPage() {
  const navigate  = useNavigate()
  const { setAuth } = useAuthStore()

  const [email,    setEmail]    = useState('admin@company.com')
  const [password, setPassword] = useState('admin123')
  const [loading,  setLoading]  = useState(false)
  const [error,    setError]    = useState('')

  /** Submit credentials to the backend auth endpoint */
  async function handleSubmit(e) {
    e.preventDefault()
    setError('')
    setLoading(true)

    try {
      const res = await apiClient.post('/auth/login', { email, password })
      // Store JWT + user profile in Zustand (persisted to localStorage)
      setAuth(res.data.token, res.data.user)
      navigate('/dashboard', { replace: true })
    } catch (err) {
      // Phase 8 auth not built yet — use demo bypass so the rest of the app is accessible
      if (err.response?.status === 404 || err.code === 'ERR_NETWORK') {
        // Demo mode: bypass auth for development
        setAuth('demo-token', { name: 'Admin', email, role: 'admin' })
        navigate('/dashboard', { replace: true })
      } else {
        setError(err.response?.data?.error || 'Login failed. Check your credentials.')
      }
    } finally {
      setLoading(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {/* Email */}
      <div>
        <label className="block text-sm font-medium text-slate-700 mb-1">Email</label>
        <input
          type="email"
          value={email}
          onChange={e => setEmail(e.target.value)}
          required
          className="w-full px-4 py-2.5 border border-slate-200 rounded-lg text-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          placeholder="admin@company.com"
        />
      </div>

      {/* Password */}
      <div>
        <label className="block text-sm font-medium text-slate-700 mb-1">Password</label>
        <input
          type="password"
          value={password}
          onChange={e => setPassword(e.target.value)}
          required
          className="w-full px-4 py-2.5 border border-slate-200 rounded-lg text-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          placeholder="••••••••"
        />
      </div>

      {/* Error message */}
      {error && (
        <p className="text-red-600 text-sm bg-red-50 border border-red-200 rounded-lg px-4 py-2">
          {error}
        </p>
      )}

      {/* Submit */}
      <button
        type="submit"
        disabled={loading}
        className="w-full bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white font-semibold py-2.5 rounded-lg transition-colors text-sm"
      >
        {loading ? 'Signing in…' : 'Sign in'}
      </button>

      {/* Demo hint */}
      <p className="text-center text-xs text-slate-400">
        Default: admin@company.com / admin123
      </p>
    </form>
  )
}

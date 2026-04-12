/**
 * NotFoundPage — 404 fallback for unknown routes.
 */
import { Link } from 'react-router-dom'

export default function NotFoundPage() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50">
      <div className="text-center">
        <p className="text-7xl font-bold text-slate-200">404</p>
        <h1 className="text-xl font-bold text-slate-700 mt-4">Page not found</h1>
        <p className="text-slate-400 text-sm mt-2">The page you're looking for doesn't exist.</p>
        <Link
          to="/dashboard"
          className="inline-block mt-6 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold px-6 py-2.5 rounded-xl transition-colors"
        >
          Go to Dashboard
        </Link>
      </div>
    </div>
  )
}

/**
 * ReportsPage — lists all ingested report documents with metadata.
 * Fetches GET /api/ingest/logs to show ingestion history.
 */
import { useState, useEffect } from 'react'
import apiClient from '@/api/client'

function Badge({ status }) {
  const styles = {
    success: 'bg-green-100 text-green-700',
    failed:  'bg-red-100  text-red-700',
    running: 'bg-blue-100 text-blue-700',
    skipped: 'bg-slate-100 text-slate-600',
  }
  return (
    <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${styles[status] || styles.skipped}`}>
      {status}
    </span>
  )
}

export default function ReportsPage() {
  const [logs,    setLogs]    = useState([])
  const [loading, setLoading] = useState(true)
  const [error,   setError]   = useState('')

  useEffect(() => {
    apiClient
      .get('/ingest/logs', { params: { limit: 30 } })
      .then(res => setLogs(res.data.logs ?? []))
      .catch(err => setError(err.response?.data?.error || 'Failed to load logs'))
      .finally(() => setLoading(false))
  }, [])

  if (loading) return <div className="flex items-center justify-center h-48 text-slate-400">Loading…</div>
  if (error)   return <div className="bg-red-50 border border-red-200 rounded-xl p-5 text-red-700 text-sm">{error}</div>

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold text-slate-800">Ingestion Reports</h1>
        <a href="/upload" className="text-sm text-blue-600 hover:underline">+ Upload new</a>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-100 bg-slate-50">
              <th className="text-left px-4 py-3 font-semibold text-slate-600">Source</th>
              <th className="text-left px-4 py-3 font-semibold text-slate-600">Started</th>
              <th className="text-right px-4 py-3 font-semibold text-slate-600">Inserted</th>
              <th className="text-right px-4 py-3 font-semibold text-slate-600">Skipped</th>
              <th className="text-right px-4 py-3 font-semibold text-slate-600">ms</th>
              <th className="text-left px-4 py-3 font-semibold text-slate-600">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-50">
            {logs.map(log => (
              <tr key={log.id} className="hover:bg-slate-50">
                <td className="px-4 py-3 text-slate-700">{log.source?.name || `Source ${log.sourceId}`}</td>
                <td className="px-4 py-3 text-slate-500 text-xs">
                  {new Date(log.startedAt).toLocaleString()}
                </td>
                <td className="px-4 py-3 text-right text-green-700 font-medium">{log.rowsInserted ?? '—'}</td>
                <td className="px-4 py-3 text-right text-amber-600">{log.rowsSkipped ?? '—'}</td>
                <td className="px-4 py-3 text-right text-slate-400">{log.durationMs ?? '—'}</td>
                <td className="px-4 py-3"><Badge status={log.status} /></td>
              </tr>
            ))}
            {logs.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                  No uploads yet. Go to Upload to add your first report.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}

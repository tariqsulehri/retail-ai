/**
 * BranchesPage — Sortable executive branch performance table.
 * Modern card-based layout with status indicators and drill-down navigation.
 */
import { useState, useEffect } from 'react'
import { useNavigate }         from 'react-router-dom'
import { useLocaleStore }      from '@/store/localeStore'
import apiClient               from '@/api/client'

function fmt(n)     { return n != null ? Number(n).toLocaleString() : '—' }
function fmtShort(n) {
  if (n == null) return '—'
  const abs = Math.abs(Number(n))
  if (abs >= 1_000_000) return (Number(n) / 1_000_000).toFixed(1) + 'M'
  if (abs >= 1_000)     return (Number(n) / 1_000).toFixed(1) + 'K'
  return Number(n).toLocaleString()
}

const STATUS_CONFIG = {
  surplus:  { bg: '#ecfdf5', text: '#065f46', dot: '#10b981', label: 'Surplus'   },
  loss:     { bg: '#fff1f2', text: '#9f1239', dot: '#f43f5e', label: 'Loss'      },
  balanced: { bg: '#f8fafc', text: '#475569', dot: '#94a3b8', label: 'Balanced'  },
}

function StatusBadge({ diff }) {
  const key = diff > 0 ? 'surplus' : diff < 0 ? 'loss' : 'balanced'
  const s   = STATUS_CONFIG[key]
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-1 rounded-full"
      style={{ background: s.bg, color: s.text }}>
      <span className="w-1.5 h-1.5 rounded-full" style={{ background: s.dot }} />
      {s.label}
    </span>
  )
}

export default function BranchesPage() {
  const { period, locale }  = useLocaleStore()
  const navigate            = useNavigate()

  const [branches, setBranches] = useState([])
  const [sortBy,   setSortBy]   = useState('total')
  const [sortDir,  setSortDir]  = useState('desc')
  const [loading,  setLoading]  = useState(true)
  const [error,    setError]    = useState('')

  useEffect(() => {
    setLoading(true)
    apiClient
      .get('/analytics/branches', { params: { period, lang: locale, sort_by: sortBy, sort_dir: sortDir } })
      .then(res => setBranches(res.data.data ?? res.data.branches ?? []))
      .catch(err => setError(err.response?.data?.error || 'Failed to load branches'))
      .finally(() => setLoading(false))
  }, [period, locale, sortBy, sortDir])

  function handleSort(col) {
    if (col === sortBy) setSortDir(d => d === 'desc' ? 'asc' : 'desc')
    else { setSortBy(col); setSortDir('desc') }
  }

  const surplusCount = branches.filter(b => (b.diff?.total ?? 0) > 0).length
  const lossCount    = branches.filter(b => (b.diff?.total ?? 0) < 0).length

  if (loading) return <LoadingScreen />
  if (error)   return <ErrorCard message={error} />

  return (
    <div className="space-y-5">

      {/* Header */}
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-2xl font-black text-slate-900 tracking-tight">Branch Performance</h1>
          <p className="text-sm text-slate-400 mt-0.5 font-medium">{branches.length} branches · {period}</p>
        </div>
        {/* Summary chips */}
        <div className="hidden md:flex items-center gap-2">
          <span className="text-xs font-bold px-3 py-1.5 rounded-full"
            style={{ background: '#ecfdf5', color: '#065f46' }}>
            {surplusCount} Surplus
          </span>
          <span className="text-xs font-bold px-3 py-1.5 rounded-full"
            style={{ background: '#fff1f2', color: '#9f1239' }}>
            {lossCount} Loss
          </span>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-2xl shadow-sm overflow-hidden"
        style={{ border: '1px solid rgba(0,0,0,0.04)' }}>
        <table className="w-full text-sm">
          <thead>
            <tr style={{ background: 'linear-gradient(135deg, #f8faff, #f1f5f9)', borderBottom: '2px solid #e2e8f0' }}>
              <th className="text-left px-5 py-4 text-xs font-black uppercase tracking-widest text-slate-500">#</th>
              <th className="text-left px-5 py-4 text-xs font-black uppercase tracking-widest text-slate-500">Branch</th>
              <SortTh col="sale" label="Sale" active={sortBy} dir={sortDir} onClick={handleSort} />
              <SortTh col="diff" label="Diff" active={sortBy} dir={sortDir} onClick={handleSort} />
              <th className="text-left px-5 py-4 text-xs font-black uppercase tracking-widest text-slate-500">Status</th>
              <th className="px-5 py-4" />
            </tr>
          </thead>
          <tbody>
            {branches.map((b, i) => {
              const diff = parseFloat(b.diff?.total) ?? 0
              return (
                <tr key={b.bid}
                  onClick={() => navigate(`/branches/${b.bid}`)}
                  className="cursor-pointer transition-colors hover:bg-indigo-50/40 group"
                  style={{ borderBottom: '1px solid #f8fafc' }}>
                  <td className="px-5 py-3.5">
                    <span className="text-xs font-bold text-slate-400 w-5 inline-block">{i + 1}</span>
                  </td>
                  <td className="px-5 py-3.5">
                    <p className="font-bold text-slate-800 group-hover:text-indigo-700 transition-colors">
                      {b.branchName || `Branch ${b.bid}`}
                    </p>
                    <p className="text-xs text-slate-400">ID: {b.bid}</p>
                  </td>
                  <td className="px-5 py-3.5">
                    <p className="font-semibold text-slate-700">{fmt(b.sale?.total)}</p>
                    <p className="text-[10px] text-slate-400 font-medium">{fmtShort(b.sale?.total)}</p>
                  </td>
                  <td className="px-5 py-3.5">
                    <p className={`font-bold ${diff >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                      {diff >= 0 ? '+' : ''}{fmt(diff)}
                    </p>
                  </td>
                  <td className="px-5 py-3.5">
                    <StatusBadge diff={diff} />
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    <svg className="w-4 h-4 text-slate-300 group-hover:text-indigo-400 transition-colors ml-auto"
                      fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                    </svg>
                  </td>
                </tr>
              )
            })}
            {branches.length === 0 && (
              <tr>
                <td colSpan={6} className="px-5 py-14 text-center text-slate-400">
                  <p className="font-medium">No data available</p>
                  <p className="text-xs mt-1">Upload a report to get started</p>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function SortTh({ col, label, active, dir, onClick }) {
  const isActive = col === active
  return (
    <th onClick={() => onClick(col)}
      className="text-left px-5 py-4 cursor-pointer select-none transition-colors"
      style={{ color: isActive ? '#6366f1' : '#64748b' }}>
      <span className="text-xs font-black uppercase tracking-widest flex items-center gap-1.5">
        {label}
        <span className="opacity-60">{isActive ? (dir === 'desc' ? '↓' : '↑') : '↕'}</span>
      </span>
    </th>
  )
}

function LoadingScreen() {
  return (
    <div className="flex flex-col items-center justify-center h-64 gap-3">
      <div className="w-8 h-8 rounded-full border-2 border-indigo-200 border-t-indigo-600 animate-spin" />
      <p className="text-slate-400 text-sm">Loading branches…</p>
    </div>
  )
}

function ErrorCard({ message }) {
  return (
    <div className="bg-rose-50 border border-rose-200 rounded-2xl p-5 text-rose-700 text-sm font-medium">
      {message}
    </div>
  )
}

/**
 * ItemsPage — 18-item performance with executive-level visualisation.
 * Color-coded bars, ranked table, surplus/loss analysis.
 */
import { useState, useEffect }  from 'react'
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell, CartesianGrid, ReferenceLine,
} from 'recharts'
import { useLocaleStore } from '@/store/localeStore'
import apiClient          from '@/api/client'

function fmt(n) { return n != null ? Number(n).toLocaleString() : '—' }

function CustomTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null
  return (
    <div className="bg-white rounded-xl shadow-xl px-4 py-3 text-sm min-w-[160px]"
      style={{ border: '1px solid #e2e8f0' }}>
      <p className="font-bold text-slate-700 mb-2 truncate max-w-[180px]">{label}</p>
      {payload.map((p, i) => (
        <div key={i} className="flex items-center gap-2 text-xs">
          <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: p.color }} />
          <span className="text-slate-500">{p.name}:</span>
          <span className="font-bold text-slate-800">{Number(p.value).toLocaleString()}</span>
        </div>
      ))}
    </div>
  )
}

export default function ItemsPage() {
  const { period, locale } = useLocaleStore()
  const [items,   setItems]   = useState([])
  const [loading, setLoading] = useState(true)
  const [error,   setError]   = useState('')

  useEffect(() => {
    setLoading(true)
    apiClient
      .get('/analytics/items', { params: { period, lang: locale } })
      .then(res => setItems(res.data.data ?? res.data.items ?? []))
      .catch(err => setError(err.response?.data?.error || 'Failed to load item performance'))
      .finally(() => setLoading(false))
  }, [period, locale])

  if (loading) return (
    <div className="flex flex-col items-center justify-center h-64 gap-3">
      <div className="w-8 h-8 rounded-full border-2 border-indigo-200 border-t-indigo-600 animate-spin" />
      <p className="text-slate-400 text-sm">Loading item data…</p>
    </div>
  )
  if (error) return (
    <div className="bg-rose-50 border border-rose-200 rounded-2xl p-5 text-rose-700 text-sm">{error}</div>
  )

  const surplusItems = items.filter(i => i.signal === 'surplus' || (i.diff ?? 0) > 0)
  const lossItems    = items.filter(i => i.signal === 'loss'    || (i.diff ?? 0) < 0)

  const chartData = items.map(i => ({
    name: (i.name || i.code || '').slice(0, 14),
    Diff: i.diff ?? 0,
    Sale: i.sale ?? 0,
  }))

  return (
    <div className="space-y-6">

      {/* Header */}
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-2xl font-black text-slate-900 tracking-tight">Item Analysis</h1>
          <p className="text-sm text-slate-400 mt-0.5 font-medium">{items.length} items · {period}</p>
        </div>
        <div className="hidden md:flex items-center gap-2">
          <span className="text-xs font-bold px-3 py-1.5 rounded-full"
            style={{ background: '#ecfdf5', color: '#065f46' }}>
            {surplusItems.length} Surplus
          </span>
          <span className="text-xs font-bold px-3 py-1.5 rounded-full"
            style={{ background: '#fff1f2', color: '#9f1239' }}>
            {lossItems.length} Loss
          </span>
        </div>
      </div>

      {/* Diff chart */}
      {chartData.length > 0 && (
        <div className="bg-white rounded-2xl p-5 shadow-sm" style={{ border: '1px solid rgba(0,0,0,0.04)' }}>
          <div className="flex items-center gap-2 mb-4">
            <div className="w-1 h-7 rounded-full" style={{ background: 'linear-gradient(180deg, #6366f1, transparent)' }} />
            <div>
              <h2 className="text-sm font-black text-slate-800 uppercase tracking-wide">Diff by Item</h2>
              <p className="text-xs text-slate-400">Negative = loss · Positive = surplus</p>
            </div>
          </div>
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={chartData} margin={{ top: 4, right: 12, left: 0, bottom: 55 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
              <XAxis dataKey="name" tick={{ fontSize: 9, fill: '#94a3b8' }} angle={-45} textAnchor="end" interval={0} />
              <YAxis tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false}
                tickFormatter={v => v >= 1000 ? (v/1000).toFixed(0)+'K' : v} />
              <ReferenceLine y={0} stroke="#e2e8f0" strokeWidth={2} />
              <Tooltip content={<CustomTooltip />} />
              <Bar dataKey="Diff" radius={[4, 4, 0, 0]}>
                {chartData.map((entry, i) => (
                  <Cell key={i} fill={entry.Diff >= 0 ? '#10b981' : '#f43f5e'} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}

      {/* Items table */}
      <div className="bg-white rounded-2xl shadow-sm overflow-hidden" style={{ border: '1px solid rgba(0,0,0,0.04)' }}>
        <table className="w-full text-sm">
          <thead>
            <tr style={{ background: 'linear-gradient(135deg, #f8faff, #f1f5f9)', borderBottom: '2px solid #e2e8f0' }}>
              {['#', 'Item', 'Dispatch', 'Sale', 'Diff', 'Status'].map((h, i) => (
                <th key={i} className={`px-5 py-4 text-xs font-black uppercase tracking-widest text-slate-500 ${
                  i > 1 ? 'text-right' : 'text-left'
                } ${i === 5 ? 'text-left' : ''}`}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {items.map((item, i) => {
              const diff   = item.diff ?? 0
              const signal = item.signal || (diff > 0 ? 'surplus' : diff < 0 ? 'loss' : 'balanced')
              const sigCfg = {
                surplus:  { bg: '#ecfdf5', text: '#065f46', dot: '#10b981', label: 'Surplus'  },
                loss:     { bg: '#fff1f2', text: '#9f1239', dot: '#f43f5e', label: 'Loss'     },
                balanced: { bg: '#f8fafc', text: '#475569', dot: '#94a3b8', label: 'Balanced' },
              }[signal] || { bg: '#f8fafc', text: '#475569', dot: '#94a3b8', label: signal }

              // Mini progress bar — sale / (dispatch || 1)
              const progress = item.dispatch ? Math.min(100, (Math.abs(item.sale) / Math.abs(item.dispatch)) * 100) : 0

              return (
                <tr key={item.code || i} className="hover:bg-indigo-50/30 transition-colors"
                  style={{ borderBottom: '1px solid #f8fafc' }}>
                  <td className="px-5 py-3.5">
                    <span className="text-xs font-bold text-slate-400">{i + 1}</span>
                  </td>
                  <td className="px-5 py-3.5">
                    <p className="font-semibold text-slate-800">{item.name || item.code}</p>
                    {item.code && item.name && (
                      <p className="text-[10px] text-slate-400">{item.code}</p>
                    )}
                    {/* Mini sale progress bar */}
                    <div className="mt-1.5 w-20 h-1 rounded-full bg-slate-100 overflow-hidden">
                      <div className="h-full rounded-full transition-all"
                        style={{ width: `${progress}%`, background: signal === 'loss' ? '#f43f5e' : '#10b981' }} />
                    </div>
                  </td>
                  <td className="px-5 py-3.5 text-right font-medium text-slate-600">{fmt(item.dispatch)}</td>
                  <td className="px-5 py-3.5 text-right font-semibold text-slate-700">{fmt(item.sale)}</td>
                  <td className={`px-5 py-3.5 text-right font-black text-base ${diff >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                    {diff >= 0 ? '+' : ''}{fmt(diff)}
                  </td>
                  <td className="px-5 py-3.5">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-1 rounded-full"
                      style={{ background: sigCfg.bg, color: sigCfg.text }}>
                      <span className="w-1.5 h-1.5 rounded-full" style={{ background: sigCfg.dot }} />
                      {sigCfg.label}
                    </span>
                  </td>
                </tr>
              )
            })}
            {items.length === 0 && (
              <tr>
                <td colSpan={6} className="px-5 py-14 text-center text-slate-400">
                  <p className="font-medium">No data available</p>
                  <p className="text-xs mt-1">Upload a report to see item analysis</p>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}

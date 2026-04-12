/**
 * BranchDetailPage — full 5-row × 18-item breakdown for a single branch.
 * Fetches GET /api/analytics/branch/:bid
 *
 * Row types: 1=Dispatch 2=Return 3=T-Dispatch 4=Sale 5=Diff
 * Diff row cells are colour-coded: green=surplus, red=loss.
 */
import { useState, useEffect } from 'react'
import { useParams, Link }     from 'react-router-dom'
import { useLocaleStore }      from '@/store/localeStore'
import apiClient               from '@/api/client'

const ITEM_CODES = [
  'sweets','biscuits','bread','rusk','pizza','cross',
  'kitchen','dg','fc','dc','nimko','icCream',
  'milk','bvit','ferozen','ghee','csd','wh',
]

const ITEM_LABELS = {
  sweets:'Sweets', biscuits:'Biscuits', bread:'Bread', rusk:'Rusk',
  pizza:'Pizza', cross:'Cross', kitchen:'Kitchen', dg:'DG',
  fc:'FC', dc:'DC', nimko:'Nimko', icCream:'Ice Cream',
  milk:'Milk', bvit:'BVIT', ferozen:'Ferozen', ghee:'Ghee',
  csd:'CSD', wh:'WH',
}

const ROW_COLORS = {
  1: 'bg-blue-50',
  2: 'bg-orange-50',
  3: 'bg-slate-50',
  4: 'bg-green-50',
  5: 'bg-purple-50 font-semibold',
}

function fmt(n) { return n != null ? Number(n).toLocaleString() : '—' }

export default function BranchDetailPage() {
  const { bid }            = useParams()
  const { period, locale } = useLocaleStore()

  const [rows,    setRows]    = useState([])
  const [loading, setLoading] = useState(true)
  const [error,   setError]   = useState('')

  useEffect(() => {
    if (!bid) return
    setLoading(true)
    apiClient
      .get(`/analytics/branch/${bid}`, { params: { period, lang: locale } })
      .then(res => setRows(res.data.data?.rows ?? res.data.rows ?? []))
      .catch(err => setError(err.response?.data?.error || 'Failed to load branch detail'))
      .finally(() => setLoading(false))
  }, [bid, period, locale])

  if (loading) return <div className="p-8 text-slate-400">Loading…</div>
  if (error)   return <div className="bg-red-50 border border-red-200 rounded-xl p-5 text-red-700 text-sm">{error}</div>

  // Find the diff row (typeId=5) to show the status banner
  const diffRow = rows.find(r => r.typeId === 5)
  const diffTotal = diffRow?.total ?? 0

  return (
    <div className="space-y-5">
      {/* Breadcrumb */}
      <div className="flex items-center gap-2 text-sm text-slate-500">
        <Link to="/branches" className="hover:text-blue-600">Branches</Link>
        <span>›</span>
        <span className="font-medium text-slate-800">Branch {bid}</span>
      </div>

      <h1 className="text-xl font-bold text-slate-800">Branch {bid} — {period} detail</h1>

      {/* Status banner */}
      <div className={`rounded-xl px-5 py-4 ${
        diffTotal > 0 ? 'bg-green-50 border border-green-200' :
        diffTotal < 0 ? 'bg-red-50 border border-red-200' :
        'bg-slate-50 border border-slate-200'
      }`}>
        <p className="text-sm font-medium">
          Net Diff:{' '}
          <span className={`text-lg font-bold ${diffTotal > 0 ? 'text-green-700' : diffTotal < 0 ? 'text-red-700' : 'text-slate-700'}`}>
            {diffTotal >= 0 ? '+' : ''}{fmt(diffTotal)}
          </span>
          {' '}·{' '}
          <span className={diffTotal > 0 ? 'text-green-600' : diffTotal < 0 ? 'text-red-600' : 'text-slate-500'}>
            {diffTotal > 0 ? 'Surplus' : diffTotal < 0 ? 'Loss' : 'Balanced'}
          </span>
        </p>
      </div>

      {/* 5-row × 18-item table */}
      {rows.length > 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50">
                <th className="sticky left-0 bg-slate-50 px-3 py-2 text-left font-semibold text-slate-600 min-w-[110px]">Type</th>
                {ITEM_CODES.map(code => (
                  <th key={code} className="px-2 py-2 font-semibold text-slate-500 text-center whitespace-nowrap">
                    {ITEM_LABELS[code]}
                  </th>
                ))}
                <th className="px-3 py-2 font-semibold text-slate-600 text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {rows.map(row => (
                <tr key={row.typeId} className={ROW_COLORS[row.typeId] || ''}>
                  <td className="sticky left-0 px-3 py-2 font-medium text-slate-700 whitespace-nowrap">
                    {row.typeName || `Type ${row.typeId}`}
                  </td>
                  {ITEM_CODES.map(code => {
                    const val = row.items?.[code] ?? row[code] ?? 0
                    const isDiff = row.typeId === 5
                    return (
                      <td key={code} className={`px-2 py-2 text-center ${
                        isDiff && val < 0 ? 'text-red-600' :
                        isDiff && val > 0 ? 'text-green-600' :
                        'text-slate-600'
                      }`}>
                        {val !== 0 ? fmt(val) : '—'}
                      </td>
                    )
                  })}
                  <td className={`px-3 py-2 text-right font-semibold ${
                    row.typeId === 5 && row.total < 0 ? 'text-red-700' :
                    row.typeId === 5 && row.total > 0 ? 'text-green-700' :
                    'text-slate-800'
                  }`}>
                    {fmt(row.total)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-10 text-center text-slate-400">
          No data for this branch in the selected period.
        </div>
      )}
    </div>
  )
}

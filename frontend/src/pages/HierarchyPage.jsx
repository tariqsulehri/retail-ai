/**
 * HierarchyPage — collapsible city → area → branch tree with aggregated totals.
 * Fetches GET /api/analytics/hierarchy
 */
import { useState, useEffect } from 'react'
import { useNavigate }         from 'react-router-dom'
import { useLocaleStore }      from '@/store/localeStore'
import apiClient               from '@/api/client'

function fmt(n) { return n != null ? Number(n).toLocaleString() : '—' }

/** Collapsible tree node */
function TreeNode({ label, sub, sale, diff, children, onBranchClick }) {
  const [open, setOpen] = useState(true)
  const hasChildren = children && children.length > 0

  return (
    <div className="mb-1">
      <div
        className={`flex items-center gap-3 px-4 py-2.5 rounded-lg ${
          hasChildren ? 'bg-slate-50 cursor-pointer hover:bg-slate-100' : 'bg-white border border-slate-100 cursor-pointer hover:bg-blue-50'
        }`}
        onClick={() => hasChildren ? setOpen(o => !o) : onBranchClick?.()}
      >
        {/* Expand/collapse icon for parent nodes */}
        {hasChildren && (
          <svg className={`w-4 h-4 text-slate-400 transition-transform ${open ? 'rotate-90' : ''}`}
            fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
          </svg>
        )}
        {!hasChildren && (
          <svg className="w-4 h-4 text-blue-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
              d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16" />
          </svg>
        )}

        {/* Label */}
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium text-slate-800 truncate">{label}</p>
          {sub && <p className="text-xs text-slate-400">{sub}</p>}
        </div>

        {/* Totals */}
        <div className="flex gap-6 text-xs text-right">
          <div>
            <p className="text-slate-400">Sale</p>
            <p className="font-semibold text-slate-700">{fmt(sale)}</p>
          </div>
          <div>
            <p className="text-slate-400">Diff</p>
            <p className={`font-semibold ${diff >= 0 ? 'text-green-600' : 'text-red-600'}`}>
              {diff >= 0 ? '+' : ''}{fmt(diff)}
            </p>
          </div>
        </div>
      </div>

      {/* Children */}
      {hasChildren && open && (
        <div className="ml-6 mt-1 border-l border-slate-200 pl-3 space-y-1">
          {children}
        </div>
      )}
    </div>
  )
}

export default function HierarchyPage() {
  const { period, locale } = useLocaleStore()
  const navigate           = useNavigate()

  const [tree,    setTree]    = useState([])
  const [loading, setLoading] = useState(true)
  const [error,   setError]   = useState('')

  useEffect(() => {
    setLoading(true)
    apiClient
      .get('/analytics/hierarchy', { params: { period, lang: locale } })
      .then(res => setTree(res.data.data ?? res.data.hierarchy ?? []))
      .catch(err => setError(err.response?.data?.error || 'Failed to load hierarchy'))
      .finally(() => setLoading(false))
  }, [period, locale])

  if (loading) return <div className="flex items-center justify-center h-48 text-slate-400">Loading…</div>
  if (error)   return <div className="bg-red-50 border border-red-200 rounded-xl p-5 text-red-700 text-sm">{error}</div>

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold text-slate-800">Geographic Hierarchy</h1>
      <p className="text-sm text-slate-500">City → Area → Branch · Click a branch to view detail</p>

      <div className="space-y-2">
        {tree.map(city => (
          <TreeNode
            key={city.cid || city.id}
            label={city.cName || city.name || `City ${city.cid}`}
            sub={`${city.areas?.length || 0} areas`}
            sale={city.totalSale}
            diff={city.totalDiff}
          >
            {(city.areas || []).map(area => (
              <TreeNode
                key={area.aid || area.id}
                label={area.aName || area.name || `Area ${area.aid}`}
                sub={`${area.branches?.length || 0} branches`}
                sale={area.totalSale}
                diff={area.totalDiff}
              >
                {(area.branches || []).map(branch => (
                  <TreeNode
                    key={branch.bid}
                    label={`Branch ${branch.bCode || branch.bid}`}
                    sale={branch.totalSale}
                    diff={branch.totalDiff}
                    onBranchClick={() => navigate(`/branches/${branch.bid}`)}
                  />
                ))}
              </TreeNode>
            ))}
          </TreeNode>
        ))}

        {tree.length === 0 && (
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-10 text-center text-slate-400">
            No hierarchy data. Upload a report first.
          </div>
        )}
      </div>
    </div>
  )
}

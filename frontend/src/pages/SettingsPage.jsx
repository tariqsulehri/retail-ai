/**
 * SettingsPage — language, period defaults, and AI model status.
 */
import { useState, useEffect } from 'react'
import { useLocaleStore }  from '@/store/localeStore'
import { useAuthStore }    from '@/store/authStore'
import apiClient           from '@/api/client'

const LOCALES  = [
  { code: 'en', name: 'English',  dir: 'ltr' },
  { code: 'ar', name: 'Arabic',   dir: 'rtl' },
  { code: 'ur', name: 'Urdu',     dir: 'rtl' },
  { code: 'fr', name: 'French',   dir: 'ltr' },
]
const PERIODS  = ['daily', 'weekly', 'monthly']

export default function SettingsPage() {
  const { locale, period, setLocale, setPeriod } = useLocaleStore()
  const { user }                                 = useAuthStore()
  const [ragStatus, setRagStatus] = useState(null)

  useEffect(() => {
    apiClient.get('/rag/status')
      .then(r => setRagStatus(r.data.data))
      .catch(() => setRagStatus({ llm: false, embedding: false }))
  }, [])

  return (
    <div className="max-w-xl space-y-6">
      <h1 className="text-xl font-bold text-slate-800">Settings</h1>

      {/* User info */}
      <Section title="Account">
        <Row label="Name"  value={user?.name  || '—'} />
        <Row label="Email" value={user?.email || '—'} />
        <Row label="Role"  value={user?.role  || '—'} />
      </Section>

      {/* Language */}
      <Section title="Language">
        <div className="grid grid-cols-2 gap-2">
          {LOCALES.map(l => (
            <button
              key={l.code}
              onClick={() => setLocale(l.code)}
              className={`flex items-center justify-between px-4 py-3 rounded-xl border text-sm font-medium transition-colors ${
                locale === l.code
                  ? 'border-blue-500 bg-blue-50 text-blue-700'
                  : 'border-slate-200 text-slate-700 hover:border-blue-300'
              }`}
            >
              <span>{l.name}</span>
              <span className="text-xs opacity-50">{l.dir.toUpperCase()}</span>
            </button>
          ))}
        </div>
      </Section>

      {/* Default period */}
      <Section title="Default Period">
        <div className="flex gap-2">
          {PERIODS.map(p => (
            <button
              key={p}
              onClick={() => setPeriod(p)}
              className={`px-4 py-2 rounded-lg text-sm font-medium border transition-colors ${
                period === p
                  ? 'bg-blue-600 text-white border-blue-600'
                  : 'border-slate-200 text-slate-700 hover:border-blue-300'
              }`}
            >
              {p.charAt(0).toUpperCase() + p.slice(1)}
            </button>
          ))}
        </div>
      </Section>

      {/* AI / Ollama status */}
      <Section title="AI Model Status">
        {ragStatus ? (
          <div className="space-y-2 text-sm">
            <StatusRow label="LLM (chat)"       ok={ragStatus.llm}       value={ragStatus.model} />
            <StatusRow label="Embedding model"   ok={ragStatus.embedding} value={process.env.VITE_EMBED_MODEL || 'nomic-embed-text'} />
            {!ragStatus.llm && (
              <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-3 text-amber-700 text-xs mt-2">
                <p className="font-semibold mb-1">To start Ollama:</p>
                <code className="block">docker exec disp_ollama ollama pull llama3</code>
                <code className="block mt-1">docker exec disp_ollama ollama pull nomic-embed-text</code>
              </div>
            )}
          </div>
        ) : (
          <p className="text-sm text-slate-400">Checking AI status…</p>
        )}
      </Section>
    </div>
  )
}

function Section({ title, children }) {
  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
      <h2 className="text-sm font-semibold text-slate-700 uppercase tracking-wide">{title}</h2>
      {children}
    </div>
  )
}

function Row({ label, value }) {
  return (
    <div className="flex items-center justify-between text-sm">
      <span className="text-slate-500">{label}</span>
      <span className="text-slate-800 font-medium">{value}</span>
    </div>
  )
}

function StatusRow({ label, ok, value }) {
  return (
    <div className="flex items-center gap-3">
      <span className={`w-2 h-2 rounded-full flex-shrink-0 ${ok ? 'bg-green-500' : 'bg-red-400'}`} />
      <span className="text-slate-600 flex-1">{label}</span>
      <span className="text-slate-400 text-xs">{value}</span>
      <span className={`text-xs font-medium ${ok ? 'text-green-600' : 'text-red-500'}`}>
        {ok ? 'Ready' : 'Offline'}
      </span>
    </div>
  )
}

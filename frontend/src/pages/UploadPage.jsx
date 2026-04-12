/**
 * UploadPage — drag-and-drop PDF/CSV report upload.
 *
 * Posts to POST /api/ingest/upload (multipart/form-data).
 * Shows real-time progress and ingestion summary on success.
 */
import { useState } from 'react'
import apiClient from '@/api/client'

export default function UploadPage() {
  const [file,        setFile]        = useState(null)
  const [periodDate,  setPeriodDate]  = useState(new Date().toISOString().split('T')[0])
  const [dragging,    setDragging]    = useState(false)
  const [uploading,   setUploading]   = useState(false)
  const [result,      setResult]      = useState(null)
  const [error,       setError]       = useState('')
  /** Accept a file from file picker or drag-and-drop */
  function acceptFile(f) {
    if (!f) return
    const ext = f.name.split('.').pop().toLowerCase()
    if (!['pdf', 'csv'].includes(ext)) {
      setError('Only PDF and CSV files are accepted.')
      return
    }
    setFile(f)
    setError('')
    setResult(null)
  }

  function handleDrop(e) {
    e.preventDefault()
    setDragging(false)
    acceptFile(e.dataTransfer.files[0])
  }

  /** Upload the selected file to the ingest endpoint */
  async function handleUpload() {
    if (!file || uploading) return
    setUploading(true)
    setError('')
    setResult(null)

    const form = new FormData()
    form.append('file',        file)
    form.append('period_date', periodDate)

    try {
      const res = await apiClient.post('/ingest/upload', form, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 120_000,   // 2-minute timeout — large PDFs take a while
      })
      setResult(res.data)
      setFile(null)
    } catch (err) {
      setError(err.response?.data?.error || 'Upload failed. Check the backend logs.')
    } finally {
      setUploading(false)
    }
  }

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <h1 className="text-xl font-bold text-slate-800">Upload Report</h1>
      <p className="text-sm text-slate-500">
        Upload a <strong>Disp Sale PDF</strong> or CSV file. The system will parse, deduplicate,
        and embed the data for AI chat automatically.
      </p>

      {/* Period date picker */}
      <div>
        <label className="block text-sm font-medium text-slate-700 mb-1">Reporting Date</label>
        <input
          type="date"
          value={periodDate}
          onChange={e => setPeriodDate(e.target.value)}
          className="border border-slate-200 rounded-lg px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
      </div>

      {/* Drop zone — label triggers the hidden file input reliably across all browsers */}
      <label
        htmlFor="file-upload"
        onDragOver={e => { e.preventDefault(); setDragging(true) }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={`block border-2 border-dashed rounded-xl p-10 text-center cursor-pointer transition-colors ${
          dragging
            ? 'border-blue-400 bg-blue-50'
            : file
              ? 'border-green-400 bg-green-50'
              : 'border-slate-200 bg-slate-50 hover:border-blue-300 hover:bg-blue-50'
        }`}
      >
        <input
          id="file-upload"
          type="file"
          accept=".pdf,.csv"
          className="hidden"
          onChange={e => acceptFile(e.target.files[0])}
          // Reset value so the same file can be re-selected after clearing
          onClick={e => { e.target.value = '' }}
        />

        {file ? (
          <>
            <svg className="w-10 h-10 text-green-500 mx-auto mb-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <p className="text-sm font-medium text-green-700">{file.name}</p>
            <p className="text-xs text-green-500 mt-1">{(file.size / 1024).toFixed(1)} KB — ready to upload</p>
          </>
        ) : (
          <>
            <svg className="w-10 h-10 text-slate-300 mx-auto mb-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}
                d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
            </svg>
            <p className="text-sm font-medium text-slate-600">Drop PDF or CSV here</p>
            <p className="text-xs text-slate-400 mt-1">or click to browse — max 50 MB</p>
          </>
        )}
      </label>

      {/* Error */}
      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-red-700 text-sm">
          {error}
        </div>
      )}

      {/* Upload button */}
      <button
        onClick={handleUpload}
        disabled={!file || uploading}
        className="w-full bg-blue-600 hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-400 text-white font-semibold py-3 rounded-xl transition-colors text-sm"
      >
        {uploading ? (
          <span className="flex items-center justify-center gap-2">
            <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
            </svg>
            Processing… this may take a minute
          </span>
        ) : 'Upload & Process'}
      </button>

      {/* Success result card */}
      {result && (
        <div className="bg-green-50 border border-green-200 rounded-xl p-5 space-y-3">
          <p className="text-green-800 font-semibold">✓ Ingestion complete</p>
          <div className="grid grid-cols-2 gap-3 text-sm">
            <Stat label="Rows Inserted" value={result.summary?.inserted} color="green" />
            <Stat label="Rows Skipped"  value={result.summary?.skipped}  color="amber" />
            <Stat label="Rows Failed"   value={result.summary?.failed}   color="red" />
            <Stat label="Total Rows"    value={result.summary?.total}    color="blue" />
          </div>
          <p className="text-xs text-green-600">
            Document ID: {result.document?.id} · Embedding triggered in background
          </p>
        </div>
      )}
    </div>
  )
}

function Stat({ label, value, color }) {
  const colors = {
    green: 'text-green-700 bg-green-100',
    amber: 'text-amber-700 bg-amber-100',
    red:   'text-red-700   bg-red-100',
    blue:  'text-blue-700  bg-blue-100',
  }
  return (
    <div className={`rounded-lg px-3 py-2 ${colors[color]}`}>
      <p className="text-xs opacity-75">{label}</p>
      <p className="text-lg font-bold">{value ?? 0}</p>
    </div>
  )
}

// ============================================================
// Axios API Client — all backend calls go through here
// Auto-attaches JWT, handles 401 logout, locale header
// ============================================================

import axios from 'axios'
import { useAuthStore }   from '@/store/authStore'
import { useLocaleStore } from '@/store/localeStore'

const api = axios.create({
  baseURL: '/api',          // Vite proxy → http://localhost:3001
  timeout: 30000,
})

// ── Request: attach JWT + locale ─────────────────────────────
api.interceptors.request.use((config) => {
  const token  = useAuthStore.getState().token
  const locale = useLocaleStore.getState().locale

  if (token)  config.headers['Authorization'] = `Bearer ${token}`
  if (locale) config.headers['Accept-Language'] = locale

  return config
})

// ── Response: auto-logout on 401 ─────────────────────────────
api.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err.response?.status === 401) {
      useAuthStore.getState().logout()
      window.location.href = '/login'
    }
    return Promise.reject(err)
  }
)

// ── Typed API methods ─────────────────────────────────────────

export const authApi = {
  login:  (email, password) => api.post('/auth/login', { email, password }),
  me:     ()                => api.get('/auth/me'),
}

export const analyticsApi = {
  summary:   (params) => api.get('/analytics/summary',   { params }),
  branches:  (params) => api.get('/analytics/branches',  { params }),
  branch:    (bid, params) => api.get(`/analytics/branch/${bid}`, { params }),
  items:     (params) => api.get('/analytics/items',     { params }),
  hierarchy: (params) => api.get('/analytics/hierarchy', { params }),
  compare:   (bids, params) => api.get('/analytics/compare', { params: { bids: bids.join(','), ...params } }),
}

export const ingestApi = {
  upload:  (formData, onProgress) => api.post('/ingest/upload', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    onUploadProgress: onProgress,
  }),
  logs:    (params) => api.get('/ingest/logs',    { params }),
  sources: ()       => api.get('/ingest/sources'),
}

export const shopSaleApi = {
  ingest:    (formData, onProgress) => api.post('/shop-sale/ingest', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    onUploadProgress: onProgress,
  }),
  summary:   (params) => api.get('/shop-sale/summary',  { params }),
  trend:     (params) => api.get('/shop-sale/trend',    { params }),
  byShop:    (params) => api.get('/shop-sale/by-shop',  { params }),
  byDept:    (params) => api.get('/shop-sale/by-dept',  { params }),
  heatmap:   (params) => api.get('/shop-sale/heatmap',  { params }),
  scatter:   (params) => api.get('/shop-sale/scatter',  { params }),
  shopDetail:(code)   => api.get(`/shop-sale/shop/${code}`),
  chat:      (body)   => api.post('/shop-sale/chat', body),
}

export const ragApi = {
  query:       (question, opts) => api.post('/rag/query',  { question, ...opts }),
  transcribe:  (audioBlob)      => {
    const fd = new FormData()
    fd.append('audio', audioBlob, 'recording.webm')
    return api.post('/voice/transcribe', fd, { headers: { 'Content-Type': 'multipart/form-data' } })
  },
}

export default api

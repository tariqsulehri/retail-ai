import { create } from 'zustand'
import { persist }  from 'zustand/middleware'

export const useLocaleStore = create(
  persist(
    (set, get) => ({
      locale:    'en',
      isRTL:     false,
      period:    'daily',   // global period selector state

      setLocale: (locale) => set({ locale }),

      setPeriod: (period) => set({ period }),
    }),
    { name: 'disp-locale' }
  )
)

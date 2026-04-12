import { create } from 'zustand'
import { persist }  from 'zustand/middleware'

export const useAuthStore = create(
  persist(
    (set) => ({
      token:   null,
      user:    null,   // { id, name, email, role, preferredLocale }

      setAuth: (token, user) => set({ token, user }),
      logout:  ()            => set({ token: null, user: null }),

      // Role helpers
      isAdmin:    (s) => s.user?.role === 'admin',
      isTopMgmt:  (s) => ['admin','top_mgmt'].includes(s.user?.role),
      isMidMgmt:  (s) => ['admin','top_mgmt','mid_mgmt'].includes(s.user?.role),
    }),
    { name: 'disp-auth' }
  )
)

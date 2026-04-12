/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  // RTL support — Tailwind applies dir-aware styles via CSS logical properties
  // We toggle `dir` attribute on <html> based on active locale
  theme: {
    extend: {
      colors: {
        brand: {
          50:  '#eff6ff',
          100: '#dbeafe',
          500: '#3b82f6',
          600: '#2563eb',
          700: '#1d4ed8',
          900: '#1e3a8a',
        },
        success: {
          light: '#dcfce7',
          DEFAULT: '#16a34a',
          dark:  '#15803d',
        },
        danger: {
          light: '#fee2e2',
          DEFAULT: '#dc2626',
          dark:  '#b91c1c',
        },
        warning: {
          light: '#fef9c3',
          DEFAULT: '#ca8a04',
        },
      },
      fontFamily: {
        // Latin (en, fr)
        sans: ['Inter', 'system-ui', 'sans-serif'],
        // Arabic / Urdu RTL
        arabic: ['Noto Naskh Arabic', 'Amiri', 'serif'],
        // Monospace for numbers in tables
        mono: ['JetBrains Mono', 'monospace'],
      },
      animation: {
        'slide-in':  'slideIn 0.2s ease-out',
        'fade-in':   'fadeIn 0.15s ease-out',
        'pulse-dot': 'pulseDot 1.4s infinite',
      },
      keyframes: {
        slideIn:  { from: { opacity: 0, transform: 'translateY(8px)' }, to: { opacity: 1, transform: 'translateY(0)' } },
        fadeIn:   { from: { opacity: 0 }, to: { opacity: 1 } },
        pulseDot: { '0%,80%,100%': { transform: 'scale(0)' }, '40%': { transform: 'scale(1)' } },
      },
    },
  },
  plugins: [],
}

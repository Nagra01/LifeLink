/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        brand: {
          red: '#DC2626',
          deep: '#B91C1C',
          navy: '#0F172A',
          slate: '#334155',
          blue: '#2563EB',
          green: '#16A34A',
          amber: '#F59E0B',
        },
      },
    },
  },
  plugins: [],
};

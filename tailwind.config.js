/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', '"Noto Sans SC"', 'system-ui', '-apple-system', 'sans-serif'],
        serif: ['"Times New Roman"', '"Noto Serif SC"', 'Georgia', 'serif'],
        mono: ['"Courier New"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      boxShadow: {
        studio: '0 12px 40px -10px rgba(15, 23, 42, 0.22)',
        'studio-dark': '0 16px 48px -12px rgba(0, 0, 0, 0.65)',
        paper: '0 10px 35px -5px rgba(15, 23, 42, 0.18), 0 4px 12px -4px rgba(15, 23, 42, 0.08)',
      },
    },
  },
  plugins: [],
};

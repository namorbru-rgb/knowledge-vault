/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        sans: ['ui-rounded', 'SF Pro Rounded', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
      },
      colors: {
        app: 'rgb(var(--bg-app) / <alpha-value>)',
        surface: 'rgb(var(--bg-surface) / <alpha-value>)',
        elevated: 'rgb(var(--bg-elevated) / <alpha-value>)',
        hover: 'rgb(var(--bg-hover) / <alpha-value>)',
        line: 'rgb(var(--border-line) / <alpha-value>)',
        fg: 'rgb(var(--text-fg) / <alpha-value>)',
        muted: 'rgb(var(--text-muted) / <alpha-value>)',
        subtle: 'rgb(var(--text-subtle) / <alpha-value>)',
        // The app's one accent colour (pine). Every `blue-*` class in the pages uses it.
        blue: {
          50: '#eef6f3', 100: '#d9ebe5', 200: '#b5d8cd', 300: '#8bc4b4', 400: '#5fa894', 500: '#3a8573',
          600: '#1f6658', 700: '#185146', 800: '#154139', 900: '#12352f', 950: '#0a201c',
        },
      },
      boxShadow: {
        card: '0 1px 2px rgb(20 40 34 / 0.04), 0 4px 16px rgb(20 40 34 / 0.07)',
      },
    },
  },
  plugins: [],
}

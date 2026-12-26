import type { Config } from 'tailwindcss'
import animate from 'tailwindcss-animate'

const v = (name: string) => `hsl(var(--${name}) / <alpha-value>)`

const config: Config = {
  darkMode: ['class'],
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        border: v('border'), input: v('input'), ring: v('ring'), background: v('background'), foreground: v('foreground'),
        primary: { DEFAULT: v('primary'), foreground: v('primary-foreground') },
        secondary: { DEFAULT: v('secondary'), foreground: v('secondary-foreground') },
        destructive: { DEFAULT: v('destructive'), foreground: v('destructive-foreground') },
        muted: { DEFAULT: v('muted'), foreground: v('muted-foreground') },
        accent: { DEFAULT: v('accent'), foreground: v('accent-foreground') },
        popover: { DEFAULT: v('popover'), foreground: v('popover-foreground') },
        card: { DEFAULT: v('card'), foreground: v('card-foreground') },
        success: v('success'), warning: v('warning'),
        brand: { DEFAULT: v('brand'), bright: v('brand-bright'), deep: v('brand-deep') },
        chart: { 1: v('chart-1'), 2: v('chart-2'), 3: v('chart-3'), 4: v('chart-4'), 5: v('chart-5') },
        sidebar: {
          DEFAULT: v('sidebar-background'), foreground: v('sidebar-foreground'),
          primary: v('sidebar-primary'), 'primary-foreground': v('sidebar-primary-foreground'),
          accent: v('sidebar-accent'), 'accent-foreground': v('sidebar-accent-foreground'),
          border: v('sidebar-border'), ring: v('sidebar-ring'),
        },
      },
      borderRadius: { lg: 'var(--radius)', md: 'calc(var(--radius) - 2px)', sm: 'calc(var(--radius) - 4px)' },
    },
  },
  plugins: [animate],
}
export default config

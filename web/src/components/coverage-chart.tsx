'use client'
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from 'recharts'
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart'
import { useT } from './providers'
import { pct } from '@/lib/format'
import type { TrendPoint } from '@/lib/types'

// Line chart of a rate over time. Buckets without data (null) break the line
// instead of being drawn as 0%.
export function TrendChart({ points }: { points: TrendPoint[] }) {
  const t = useT()
  if (points.length === 0 || points.every((p) => p.value === null)) {
    return <p className="text-sm text-muted-foreground">{t('common.noData')}</p>
  }
  const data = points.map((p) => ({
    date: new Date(p.start).toLocaleDateString(),
    value: p.value === null ? null : p.value * 100,
    samples: p.samples,
  }))
  const config = {
    value: { label: t('dash.rate30d'), color: 'hsl(var(--chart-1))' },
  } satisfies ChartConfig
  return (
    <ChartContainer config={config} className="h-56 w-full aspect-auto">
      <LineChart data={data} margin={{ left: 8, right: 12, top: 8 }}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="date" tickLine={false} axisLine={false} tickMargin={8} minTickGap={24} />
        <YAxis
          domain={[0, 100]}
          tickLine={false}
          axisLine={false}
          width={40}
          tickFormatter={(v: number) => `${v}%`}
        />
        <ChartTooltip
          cursor={false}
          content={<ChartTooltipContent indicator="line" />}
        />
        <Line
          dataKey="value"
          type="monotone"
          stroke="var(--color-value)"
          strokeWidth={2}
          dot={false}
          connectNulls={false}
        />
      </LineChart>
    </ChartContainer>
  )
}

export function trendSummary(points: TrendPoint[]): string {
  const last = [...points].reverse().find((p) => p.value !== null)
  return last ? pct(last.value) : '—'
}

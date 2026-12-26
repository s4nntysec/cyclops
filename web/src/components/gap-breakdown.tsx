'use client'
import { Cell, Pie, PieChart } from 'recharts'
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart'
import { Progress } from '@/components/ui/progress'
import { cn } from '@/lib/utils'
import { useT } from './providers'
import type { GapType } from '@/lib/types'

const ORDER: GapType[] = ['telemetry_gap', 'rule_gap', 'rule_silent', 'tuning_gap']
const KEY: Record<GapType, string> = { telemetry_gap: 'telemetry', rule_gap: 'rule', rule_silent: 'silent', tuning_gap: 'tuning' }
const COLOR: Record<GapType, string> = {
  telemetry_gap: 'hsl(var(--chart-5))',
  rule_gap: 'hsl(var(--chart-3))',
  rule_silent: 'hsl(var(--chart-4))',
  tuning_gap: 'hsl(var(--chart-1))',
}
const BAR: Record<GapType, string> = {
  telemetry_gap: '[&>div]:bg-rose-500',
  rule_gap: '[&>div]:bg-orange-500',
  rule_silent: '[&>div]:bg-amber-500',
  tuning_gap: '[&>div]:bg-sky-500',
}

// Bar breakdown using shadcn Progress. Counts are open (unresolved) gaps.
export function GapBreakdown({ counts }: { counts: Partial<Record<GapType, number>> }) {
  const t = useT()
  const total = ORDER.reduce((n, k) => n + (counts[k] ?? 0), 0)
  if (total === 0) return <p className="text-sm text-muted-foreground">{t('common.noData')}</p>
  return (
    <ul className="space-y-3">
      {ORDER.map((k) => {
        const n = counts[k] ?? 0
        return (
          <li key={k} className="space-y-1.5 text-sm">
            <div className="flex justify-between text-xs">
              <span className="text-muted-foreground">{t(`gap.${k}`)}</span>
              <span className="font-medium tabular-nums">{n}</span>
            </div>
            <Progress value={(n / total) * 100} className={cn('h-2 bg-muted', BAR[k])} />
          </li>
        )
      })}
    </ul>
  )
}

export function GapDonut({ counts }: { counts: Partial<Record<GapType, number>> }) {
  const t = useT()
  const total = ORDER.reduce((n, k) => n + (counts[k] ?? 0), 0)
  const data = ORDER.map((k) => ({ key: KEY[k], value: counts[k] ?? 0 })).filter((d) => d.value > 0)
  const config: ChartConfig = Object.fromEntries(
    ORDER.map((k) => [KEY[k], { label: t(`gap.${k}`), color: COLOR[k] }])
  )
  return (
    <div className="relative h-32 w-32 shrink-0">
      <ChartContainer config={config} className="h-full w-full aspect-auto">
        <PieChart>
          <ChartTooltip cursor={false} content={<ChartTooltipContent hideLabel nameKey="key" />} />
          {data.length > 0 && (
            <Pie data={data} dataKey="value" nameKey="key" innerRadius={38} outerRadius={56} strokeWidth={2} paddingAngle={2}>
              {data.map((d) => <Cell key={d.key} fill={COLOR[ORDER.find((k) => KEY[k] === d.key)!]} />)}
            </Pie>
          )}
        </PieChart>
      </ChartContainer>
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-lg font-semibold tabular-nums">
        {total}
      </div>
    </div>
  )
}

'use client'
import Link from 'next/link'
import { Download } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PageHeader } from '@/components/page-header'
import { EmptyState, LoadingState } from '@/components/states'
import { ErrorAlert } from '@/components/error-alert'
import { TrendChart } from '@/components/coverage-chart'
import { GapBreakdown, GapDonut } from '@/components/gap-breakdown'
import { StatusBadge, VerdictBadge } from '@/components/campaign-status'
import { dt, pct, seconds } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useT } from '@/components/providers'

export default function Dashboard() {
  const t = useT()
  const sum = useQuery({ queryKey: ['summary', 30], queryFn: () => api.scoreboard.summary(30) })
  const trend = useQuery({ queryKey: ['trend', 30], queryFn: () => api.scoreboard.trend({ metric: 'detection_rate', days: 30, granularity: 'daily' }) })
  const recent = useQuery({ queryKey: ['campaigns', 'recent'], queryFn: () => api.campaigns.list({ limit: 10 }), refetchInterval: 15_000 })

  if (sum.isLoading) return <LoadingState />
  if (sum.error || !sum.data) return <ErrorAlert error={sum.error} />
  const s = sum.data
  const rateColor = s.detection_rate === null ? '' : s.detection_rate >= 0.8
    ? '[&>div]:bg-emerald-500' : s.detection_rate >= 0.5 ? '[&>div]:bg-amber-500' : '[&>div]:bg-red-500'

  return (
    <div className="space-y-6">
      <PageHeader title={t('nav.dashboard')}>
        <Button asChild variant="outline" size="sm">
          <a href="/api/v1/report?days=30" download>
            <Download className="h-4 w-4" />{t('dash.download')}
          </a>
        </Button>
      </PageHeader>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">{t('dash.rate30d')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="text-3xl font-semibold tabular-nums">{pct(s.detection_rate)}</div>
            <Progress value={s.detection_rate === null ? 0 : s.detection_rate * 100} className={cn('h-2', rateColor)} />
            <p className="text-xs text-muted-foreground">
              {s.has_data ? t('dash.rateHint', { detected: s.detected, conclusive: s.conclusive }) : t('dash.noConclusive')}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">{t('dash.mttd')}</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="space-y-2 text-sm">
              <div className="flex items-center justify-between"><dt className="text-muted-foreground">P50</dt><dd className="font-mono font-medium">{seconds(s.mttd_p50_seconds)}</dd></div>
              <div className="flex items-center justify-between"><dt className="text-muted-foreground">P95</dt><dd className="font-mono font-medium">{seconds(s.mttd_p95_seconds)}</dd></div>
            </dl>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">{t('nav.campaigns')}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-semibold tabular-nums">{s.campaigns_last_7d}</p>
            <p className="text-xs text-muted-foreground">{t('dash.last7')}</p>
            <p className="mt-2 text-xs text-muted-foreground">{t('dash.inconclusiveExcluded', { n: s.inconclusive })}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">{t('dash.openGaps')}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-center gap-3">
              <GapDonut counts={s.open_gaps} />
              <div className="min-w-0 flex-1"><GapBreakdown counts={s.open_gaps} /></div>
            </div>
          </CardContent>
        </Card>
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('dash.trend30d')}</CardTitle>
        </CardHeader>
        <CardContent>
          {trend.isLoading ? <LoadingState /> : trend.error ? <ErrorAlert error={trend.error} /> : <TrendChart points={trend.data?.items ?? []} />}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('dash.latest')}</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {recent.isLoading ? <div className="p-6"><LoadingState /></div> : recent.error ? <div className="p-6"><ErrorAlert error={recent.error} /></div> : recent.data && recent.data.items.length === 0 ? (
            <div className="p-6"><EmptyState title={t('dash.empty')} /></div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-6">{t('col.technique')}</TableHead>
                  <TableHead>{t('col.host')}</TableHead>
                  <TableHead>{t('col.status')}</TableHead>
                  <TableHead>{t('col.verdict')}</TableHead>
                  <TableHead className="pr-6">{t('col.created')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recent.data?.items.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell className="pl-6">
                      <Link href={`/campaigns/detail/?id=${c.id}`} className="font-medium underline-offset-4 hover:underline">{c.technique_id}</Link>
                    </TableCell>
                    <TableCell className="font-mono text-xs">{c.target_host}</TableCell>
                    <TableCell><StatusBadge status={c.status} /></TableCell>
                    <TableCell><VerdictBadge verdict={c.verdict} /></TableCell>
                    <TableCell className="pr-6 text-muted-foreground">{dt(c.created_at)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

'use client'
import Link from 'next/link'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import type { RetestStatus } from '@/lib/types'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PageHeader } from '@/components/page-header'
import { EmptyState, LoadingState } from '@/components/states'
import { ErrorAlert } from '@/components/error-alert'
import { useT } from '@/components/providers'
import { useUser } from '@/lib/user'
import type { Tone } from '@/lib/tones'

const TONE: Record<RetestStatus, Tone> = {
  fixed: 'success', still_gap: 'destructive', pending: 'info', running: 'info', inconclusive: 'warning', cancelled: 'muted', error: 'destructive',
}
const when = (iso?: string | null) => (iso ? new Date(iso).toLocaleString() : '—')
const hours = (s: number | null) => (s == null ? '—' : `${(s / 3600).toFixed(1)} h`)

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-xs font-medium text-muted-foreground">{label}</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="text-2xl font-semibold tabular-nums">{value}</div>
      </CardContent>
    </Card>
  )
}

export default function Retests() {
  const t = useT()
  const user = useUser()
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['retests'], queryFn: () => api.retests.list(), refetchInterval: 30_000 })
  const start = useMutation({ mutationFn: (id: string) => api.retests.start(id), onSuccess: () => qc.invalidateQueries({ queryKey: ['retests'] }) })
  if (q.isLoading) return <LoadingState />
  const m = q.data?.metrics
  const items = q.data?.items ?? []
  const canAct = user?.role === 'operator' || user?.role === 'admin'
  return (
    <div className="space-y-4">
      <PageHeader title={t('nav.retests')} />
      <ErrorAlert error={q.error ?? start.error} />
      {m && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label={t('retests.fixed')} value={m.fixed} />
          <Stat label={t('retests.stillOpen')} value={m.still_gap} />
          <Stat label={t('retests.meanTime')} value={hours(m.mean_seconds_to_close)} />
          <Stat label={t('retests.regressions')} value={m.regressions} />
        </div>
      )}
      <Card>
        <CardContent className="p-0">
          {items.length === 0 ? (
            <div className="p-6"><EmptyState title={t('retests.empty')} /></div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-6">{t('col.inject')}</TableHead>
                  <TableHead>{t('col.host')}</TableHead>
                  <TableHead>{t('col.status')}</TableHead>
                  <TableHead>{t('col.attempts')}</TableHead>
                  <TableHead>{t('col.dueFinished')}</TableHead>
                  <TableHead>{t('col.note')}</TableHead>
                  <TableHead className="pr-6" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((r) => (
                  <TableRow key={r.id} className="align-top">
                    <TableCell className="pl-6">
                      <span className="font-mono text-xs">{r.inject_id}</span>
                      <div className="text-xs text-muted-foreground">{r.technique_id}</div>
                    </TableCell>
                    <TableCell className="font-mono text-xs">{r.target_host}</TableCell>
                    <TableCell><Badge variant={TONE[r.status]}>{r.status.replace('_', ' ')}</Badge></TableCell>
                    <TableCell className="tabular-nums">{r.attempts}</TableCell>
                    <TableCell className="text-xs">{r.status === 'pending' ? when(r.not_before) : when(r.finished_at)}</TableCell>
                    <TableCell className="max-w-xs text-xs text-muted-foreground">
                      {r.note}
                      {r.campaign_id && (
                        <> · <Link className="font-medium text-foreground underline-offset-4 hover:underline" href={`/campaigns/detail/?id=${r.campaign_id}`}>{t('retests.campaign')}</Link></>
                      )}
                    </TableCell>
                    <TableCell className="pr-6">
                      {canAct && r.status === 'pending' && (
                        <Button variant="ghost" size="sm" disabled={start.isPending} onClick={() => start.mutate(r.id)}>{t('retests.retestNow')}</Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
      <p className="text-xs text-muted-foreground">{t('retests.help')}</p>
    </div>
  )
}

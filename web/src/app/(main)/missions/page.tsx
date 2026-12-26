'use client'
import Link from 'next/link'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PageHeader } from '@/components/page-header'
import { EmptyState, LoadingState } from '@/components/states'
import { ErrorAlert } from '@/components/error-alert'
import { MISSION_TONE } from '@/lib/tones'
import { dt } from '@/lib/format'
import { useT } from '@/components/providers'
import { useUser } from '@/lib/user'

export default function Missions() {
  const t = useT()
  const user = useUser()
  const q = useQuery({ queryKey: ['missions'], queryFn: api.missions.list, refetchInterval: 5_000 })
  const canStart = user?.role === 'operator' || user?.role === 'admin'
  return (
    <div className="space-y-4">
      <PageHeader title={t('nav.missions')}>
        {canStart && <Button asChild size="sm"><Link href="/missions/new/">{t('missions.new')}</Link></Button>}
      </PageHeader>
      <p className="max-w-3xl text-sm text-muted-foreground">{t('missions.intro')}</p>
      <ErrorAlert error={q.error} />
      {q.isLoading ? <LoadingState /> : q.data?.items.length === 0 ? <EmptyState title={t('missions.empty')} /> : (
        <Card>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-6">{t('col.goal')}</TableHead>
                  <TableHead>{t('col.host')}</TableHead>
                  <TableHead>{t('col.status')}</TableHead>
                  <TableHead>{t('col.steps')}</TableHead>
                  <TableHead>{t('col.planner')}</TableHead>
                  <TableHead>{t('col.by')}</TableHead>
                  <TableHead className="pr-6">{t('col.started')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {q.data?.items.map((m) => (
                  <TableRow key={m.id}>
                    <TableCell className="max-w-xs truncate pl-6">
                      <Link href={`/missions/detail/?id=${m.id}`} className="font-medium underline-offset-4 hover:underline">{m.goal}</Link>
                      {m.autonomous && <Badge variant="info" className="ml-2">{t('missionDetail.autonomous')}</Badge>}
                    </TableCell>
                    <TableCell>
                      {m.target_host || t('missions.anyHost')}
                      {m.dry_run && <span className="ml-1 text-xs text-muted-foreground">{t('missions.dry')}</span>}
                    </TableCell>
                    <TableCell><Badge variant={MISSION_TONE[m.status] ?? 'muted'}>{m.status}</Badge></TableCell>
                    <TableCell className="tabular-nums">{m.usage.steps ?? 0} / {m.budget.max_steps ?? '–'}</TableCell>
                    <TableCell className="text-xs">{m.planner}</TableCell>
                    <TableCell>{m.initiated_by}</TableCell>
                    <TableCell className="pr-6 text-muted-foreground">{dt(m.created_at)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  )
}

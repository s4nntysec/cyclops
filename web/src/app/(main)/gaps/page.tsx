'use client'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PageHeader } from '@/components/page-header'
import { LoadingState } from '@/components/states'
import { ErrorAlert } from '@/components/error-alert'
import { GapBreakdown } from '@/components/gap-breakdown'
import { dt } from '@/lib/format'
import { useT } from '@/components/providers'

export default function Gaps() {
  const t = useT()
  const sum = useQuery({ queryKey: ['summary', 30], queryFn: () => api.scoreboard.summary(30) })
  const gaps = useQuery({ queryKey: ['coverage-gaps'], queryFn: api.plan.gaps })
  return (
    <div className="space-y-4">
      <PageHeader title={t('nav.gaps')} />
      <ErrorAlert error={sum.error ?? gaps.error} />
      <Card>
        <CardHeader><CardTitle className="text-base">{t('gaps.byType')}</CardTitle></CardHeader>
        <CardContent>
          {sum.isLoading ? <LoadingState /> : <GapBreakdown counts={sum.data?.open_gaps ?? {}} />}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="text-base">{t('gaps.noProven')}</CardTitle></CardHeader>
        <CardContent className="p-0">
          {gaps.isLoading ? <div className="p-6"><LoadingState /></div> : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-6">{t('col.technique')}</TableHead>
                  <TableHead>{t('col.tactic')}</TableHead>
                  <TableHead>{t('col.why')}</TableHead>
                  <TableHead className="pr-6">{t('col.lastTested')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {gaps.data?.items.map((g) => (
                  <TableRow key={g.technique_id}>
                    <TableCell className="pl-6">
                      <span className="font-mono">{g.technique_id}</span>
                      <div className="text-xs text-muted-foreground">{g.technique_name}</div>
                    </TableCell>
                    <TableCell>{g.tactic}</TableCell>
                    <TableCell>{g.reason}</TableCell>
                    <TableCell className="pr-6 text-muted-foreground">{dt(g.last_tested)}</TableCell>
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

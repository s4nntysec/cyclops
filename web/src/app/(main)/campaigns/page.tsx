'use client'
import Link from 'next/link'
import { Suspense, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PageHeader } from '@/components/page-header'
import { EmptyState, LoadingState } from '@/components/states'
import { ErrorAlert } from '@/components/error-alert'
import { StatusBadge, VerdictBadge } from '@/components/campaign-status'
import { dt } from '@/lib/format'
import { useT } from '@/components/providers'

const STATUSES = ['planned', 'running', 'completed', 'aborted', 'error']
const PAGE = 20
const ALL = '__all__'

function Campaigns() {
  const t = useT()
  const qc = useQueryClient()
  const sp = useSearchParams()
  const [status, setStatus] = useState('')
  const [tech, setTech] = useState(sp.get('technique_id') ?? '')
  const [offset, setOffset] = useState(0)
  const validTech = tech === '' || /^T\d{4}(\.\d{3})?$/.test(tech)
  const q = useQuery({
    queryKey: ['campaigns', status, tech, offset], enabled: validTech, refetchInterval: 10_000,
    queryFn: () => api.campaigns.list({ status, technique_id: tech, limit: PAGE, offset }),
  })
  const abort = useMutation({ mutationFn: (id: string) => api.campaigns.abort(id), onSuccess: () => qc.invalidateQueries({ queryKey: ['campaigns'] }) })

  return (
    <div className="space-y-4">
      <PageHeader title={t('nav.campaigns')}>
        <Button asChild size="sm"><Link href="/campaigns/new/">{t('campaigns.new')}</Link></Button>
      </PageHeader>
      <div className="flex flex-wrap items-center gap-3">
        <Select value={status || ALL} onValueChange={(v) => { setStatus(v === ALL ? '' : v); setOffset(0) }}>
          <SelectTrigger className="w-[180px]" aria-label={t('col.status')}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{t('common.allStatuses')}</SelectItem>
            {STATUSES.map((s) => <SelectItem key={s} value={s}>{t(`status.${s}`)}</SelectItem>)}
          </SelectContent>
        </Select>
        <Input
          aria-label={t('col.technique')}
          placeholder="T1059.001"
          value={tech}
          onChange={(e) => { setTech(e.target.value.trim()); setOffset(0) }}
          className="w-48"
        />
        {!validTech && <span className="text-xs text-red-400">{t('campaigns.techHint')}</span>}
      </div>
      <ErrorAlert error={q.error ?? abort.error} />
      {q.isLoading ? <LoadingState /> : q.data && q.data.items.length === 0 ? <EmptyState title={t('campaigns.empty')} /> : (
        <>
          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-6">{t('col.technique')}</TableHead>
                    <TableHead>{t('col.inject')}</TableHead>
                    <TableHead>{t('col.host')}</TableHead>
                    <TableHead>{t('col.mode')}</TableHead>
                    <TableHead>{t('col.status')}</TableHead>
                    <TableHead>{t('col.verdict')}</TableHead>
                    <TableHead>{t('campDetail.executionResult')}</TableHead>
                    <TableHead>{t('col.by')}</TableHead>
                    <TableHead>{t('col.created')}</TableHead>
                    <TableHead className="pr-6" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {q.data?.items.map((c) => (
                    <TableRow key={c.id}>
                      <TableCell className="pl-6">
                        <Link href={`/campaigns/detail/?id=${c.id}`} className="font-medium underline-offset-4 hover:underline">{c.technique_id}</Link>
                      </TableCell>
                      <TableCell className="font-mono text-xs">{c.inject_id}</TableCell>
                      <TableCell className="font-mono text-xs">{c.target_host}</TableCell>
                      <TableCell>{c.mode}</TableCell>
                      <TableCell><StatusBadge status={c.status} /></TableCell>
                      <TableCell><VerdictBadge verdict={c.verdict} /></TableCell>
                      <TableCell>{c.execution_status ? <Badge variant="secondary">{c.execution_status}</Badge> : '—'}</TableCell>
                      <TableCell>{c.initiated_by}</TableCell>
                      <TableCell className="text-muted-foreground">{dt(c.created_at)}</TableCell>
                      <TableCell className="pr-6">
                        {(c.status === 'running' || c.status === 'planned') && (
                          <Button
                            variant="destructive"
                            size="sm"
                            disabled={abort.isPending}
                            onClick={() => confirm(t('campaigns.abortConfirm', { host: c.target_host })) && abort.mutate(c.id)}
                          >
                            {t('common.abort')}
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
          <div className="flex items-center justify-between text-sm text-muted-foreground">
            <span>{t('common.totalN', { n: q.data?.total ?? 0 })}</span>
            <span className="flex gap-2">
              <Button variant="outline" size="sm" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>{t('common.previous')}</Button>
              <Button variant="outline" size="sm" disabled={offset + PAGE >= (q.data?.total ?? 0)} onClick={() => setOffset(offset + PAGE)}>{t('common.next')}</Button>
            </span>
          </div>
        </>
      )}
    </div>
  )
}
export default function Page() { return <Suspense fallback={<LoadingState />}><Campaigns /></Suspense> }

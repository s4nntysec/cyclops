'use client'
import Link from 'next/link'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PageHeader } from '@/components/page-header'
import { EmptyState, LoadingState } from '@/components/states'
import { ErrorAlert } from '@/components/error-alert'
import { SIGMA_TONE } from '@/lib/tones'
import { dt } from '@/lib/format'
import { useT } from '@/components/providers'

const ALL = '__all__'

export default function SigmaList() {
  const t = useT()
  const [status, setStatus] = useState('')
  const q = useQuery({ queryKey: ['sigma', status], queryFn: () => api.sigma.list(status) })
  return (
    <div className="space-y-4">
      <PageHeader title={t('nav.sigma')} />
      <Select value={status || ALL} onValueChange={(v) => setStatus(v === ALL ? '' : v)}>
        <SelectTrigger className="w-[200px]" aria-label={t('col.status')}><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>{t('common.all')}</SelectItem>
          {Object.keys(SIGMA_TONE).map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
        </SelectContent>
      </Select>
      <ErrorAlert error={q.error} />
      {q.isLoading ? <LoadingState /> : q.data && q.data.items.length === 0 ? <EmptyState title={t('sigma.empty')} /> : (
        <Card>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-6">{t('col.title')}</TableHead>
                  <TableHead>{t('col.technique')}</TableHead>
                  <TableHead>{t('col.status')}</TableHead>
                  <TableHead>{t('col.reviewedBy')}</TableHead>
                  <TableHead className="pr-6">{t('col.created')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {q.data?.items.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="pl-6">
                      <Link href={`/sigma/detail/?id=${r.id}`} className="font-medium underline-offset-4 hover:underline">{r.title}</Link>
                    </TableCell>
                    <TableCell className="font-mono text-xs">{r.technique_id}</TableCell>
                    <TableCell><Badge variant={SIGMA_TONE[r.status]}>{r.status}</Badge></TableCell>
                    <TableCell>{r.reviewed_by ?? '—'}</TableCell>
                    <TableCell className="pr-6 text-muted-foreground">{dt(r.created_at)}</TableCell>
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

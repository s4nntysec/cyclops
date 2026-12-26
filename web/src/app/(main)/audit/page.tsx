'use client'
import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { CheckCircle2, XCircle } from 'lucide-react'
import { api } from '@/lib/api'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PageHeader } from '@/components/page-header'
import { LoadingState } from '@/components/states'
import { ErrorAlert } from '@/components/error-alert'
import { dt } from '@/lib/format'
import { useUser } from '@/lib/user'
import { useT } from '@/components/providers'

const ALL = '__all__'
const ENTITIES = ['campaign', 'sigma_rule', 'approval', 'plan_item', 'session']

export default function Audit() {
  const t = useT()
  const user = useUser()
  const [entityType, setEntityType] = useState('')
  const [entityId, setEntityId] = useState('')
  const q = useQuery({ queryKey: ['audit', entityType, entityId], queryFn: () => api.audit.list({ entity_type: entityType, entity_id: entityId, limit: 200 }) })
  const verify = useMutation({ mutationFn: api.audit.verify })
  const canVerify = user?.role === 'reviewer' || user?.role === 'admin'
  return (
    <div className="space-y-4">
      <PageHeader title={t('nav.audit')}>
        {canVerify && <Button size="sm" disabled={verify.isPending} onClick={() => verify.mutate()}>{t('audit.verify')}</Button>}
      </PageHeader>
      {verify.data && (verify.data.valid ? (
        <Alert variant="success">
          <CheckCircle2 className="h-4 w-4" />
          <AlertDescription>{t('audit.valid', { n: verify.data.entries_checked })}</AlertDescription>
        </Alert>
      ) : (
        <Alert variant="destructive">
          <XCircle className="h-4 w-4" />
          <AlertDescription>{t('audit.broken', { seq: verify.data.broken_at_seq ?? '' })}</AlertDescription>
        </Alert>
      ))}
      <ErrorAlert error={q.error ?? verify.error} />
      <div className="flex flex-wrap items-center gap-3">
        <Select value={entityType || ALL} onValueChange={(v) => setEntityType(v === ALL ? '' : v)}>
          <SelectTrigger className="w-[200px]" aria-label={t('col.entity')}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{t('common.allEntities')}</SelectItem>
            {ENTITIES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
          </SelectContent>
        </Select>
        <Input
          aria-label={t('audit.entityId')}
          placeholder={t('audit.entityId')}
          value={entityId}
          onChange={(e) => setEntityId(e.target.value.trim())}
          className="w-80 max-w-full"
        />
      </div>
      {q.isLoading ? <LoadingState /> : (
        <Card>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-6">#</TableHead>
                  <TableHead>{t('col.when')}</TableHead>
                  <TableHead>{t('col.actor')}</TableHead>
                  <TableHead>{t('col.action')}</TableHead>
                  <TableHead>{t('col.entity')}</TableHead>
                  <TableHead className="pr-6">{t('col.detail')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {q.data?.items.map((e) => (
                  <TableRow key={e.seq}>
                    <TableCell className="pl-6 tabular-nums">{e.seq}</TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground">{dt(e.created_at)}</TableCell>
                    <TableCell>{e.actor}</TableCell>
                    <TableCell>{e.action}</TableCell>
                    <TableCell className="font-mono text-xs">
                      {e.entity_type}
                      <div className="text-muted-foreground">{e.entity_id}</div>
                    </TableCell>
                    <TableCell className="max-w-md truncate pr-6 font-mono text-xs text-muted-foreground" title={JSON.stringify(e.payload)}>
                      {JSON.stringify(e.payload)}
                    </TableCell>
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

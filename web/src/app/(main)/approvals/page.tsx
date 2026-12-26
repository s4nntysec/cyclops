'use client'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Info, TriangleAlert } from 'lucide-react'
import { api } from '@/lib/api'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { PageHeader } from '@/components/page-header'
import { EmptyState, LoadingState } from '@/components/states'
import { ErrorAlert } from '@/components/error-alert'
import { countdown, dt } from '@/lib/format'
import { useUser } from '@/lib/user'
import { useT } from '@/components/providers'

export default function Approvals() {
  const t = useT()
  const user = useUser()
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['approvals'], queryFn: api.approvals.pending, refetchInterval: 30_000 })
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(i) }, [])
  const [rejecting, setRejecting] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [warning, setWarning] = useState<string | null>(null)
  const settle = (r: { warning?: string }) => { setWarning(r.warning ?? null); setRejecting(null); setReason(''); qc.invalidateQueries({ queryKey: ['approvals'] }) }
  const approve = useMutation({ mutationFn: (id: string) => api.approvals.approve(id), onSuccess: settle })
  const reject = useMutation({ mutationFn: (id: string) => api.approvals.reject(id, reason.trim()), onSuccess: settle })
  const reviewer = user?.role === 'reviewer' || user?.role === 'admin'

  return (
    <div className="space-y-4">
      <PageHeader title={t('nav.approvals')} />
      {!reviewer && (
        <Alert variant="warning">
          <Info className="h-4 w-4" />
          <AlertDescription>{t('approvals.notReviewer')}</AlertDescription>
        </Alert>
      )}
      {warning && (
        <Alert variant="warning">
          <TriangleAlert className="h-4 w-4" />
          <AlertDescription>{warning}</AlertDescription>
        </Alert>
      )}
      <ErrorAlert error={q.error ?? approve.error} />
      {q.isLoading ? <LoadingState /> : q.data?.items.length === 0 ? <EmptyState title={t('approvals.empty')} /> : (
        <div className="grid gap-4 md:grid-cols-2">
          {q.data?.items.map((a) => {
            const left = countdown(a.expires_at, now)
            const own = a.requested_by === user?.username
            return (
              <Card key={a.id}>
                <CardContent className="space-y-3 p-4">
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <Badge variant="outline">{a.entity_type}</Badge>
                    <span className={left === 'expired' ? 'text-red-400' : 'text-amber-400'}>{t('approvals.expiresIn', { left })}</span>
                  </div>
                  <p className="text-sm text-muted-foreground">{t('approvals.requestedBy', { by: a.requested_by, at: dt(a.requested_at) })}</p>
                  {a.entity_type === 'campaign' && (
                    <p className="text-sm">
                      <Link href={`/campaigns/detail/?id=${a.entity_id}`} className="font-medium underline-offset-4 hover:underline">{t('approvals.viewCampaign')}</Link>
                    </p>
                  )}
                  {reviewer && (own ? <p className="text-xs text-muted-foreground">{t('approvals.ownRequest')}</p> : (
                    <div className="flex gap-2">
                      <Button size="sm" disabled={approve.isPending || left === 'expired'} onClick={() => approve.mutate(a.id)}>{t('common.approve')}</Button>
                      <Button size="sm" variant="destructive" onClick={() => setRejecting(a.id)}>{t('common.reject')}</Button>
                    </div>
                  ))}
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}
      <Dialog open={rejecting !== null} onOpenChange={(o) => { if (!o) { setRejecting(null); setReason('') } }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('approvals.rejectTitle')}</DialogTitle>
            <DialogDescription>{t('approvals.reasonRequired')}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="r">{t('approvals.reasonRequired')}</Label>
            <Textarea id="r" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} autoFocus />
          </div>
          <ErrorAlert error={reject.error} />
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => { setRejecting(null); setReason('') }}>{t('common.cancel')}</Button>
            <Button variant="destructive" disabled={!reason.trim() || reject.isPending} onClick={() => rejecting && reject.mutate(rejecting)}>{t('common.reject')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

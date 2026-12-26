'use client'
import { Suspense, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ExternalLink, Info } from 'lucide-react'
import { api } from '@/lib/api'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PageHeader } from '@/components/page-header'
import { LoadingState } from '@/components/states'
import { ErrorAlert } from '@/components/error-alert'
import { SigmaViewer } from '@/components/sigma-viewer'
import { isHttpsUrl } from '@/lib/format'
import { useUser } from '@/lib/user'
import { useT } from '@/components/providers'
import { SIGMA_TONE } from '@/lib/tones'

function Detail() {
  const t = useT()
  const id = useSearchParams().get('id')
  const user = useUser()
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['sigma', 'one', id], queryFn: () => api.sigma.get(id!), enabled: !!id })
  const [modal, setModal] = useState<'reject' | 'promote' | null>(null)
  const [text, setText] = useState('')
  const done = () => { setModal(null); setText(''); qc.invalidateQueries({ queryKey: ['sigma'] }) }
  const approve = useMutation({ mutationFn: () => api.sigma.approve(id!), onSuccess: done })
  const reject = useMutation({ mutationFn: () => api.sigma.reject(id!, text.trim()), onSuccess: done })
  const promote = useMutation({ mutationFn: () => api.sigma.promote(id!, text.trim()), onSuccess: done })

  if (!id) return <ErrorAlert error={new Error(t('sigma.missingId'))} />
  if (q.isLoading) return <LoadingState />
  if (q.error || !q.data) return <ErrorAlert error={q.error} />
  const r = q.data
  const reviewer = user?.role === 'reviewer' || user?.role === 'admin'
  const canReview = reviewer && (r.status === 'draft' || r.status === 'pending_review')
  const canReject = reviewer && ['draft', 'pending_review', 'approved'].includes(r.status)
  const canPromote = user?.role === 'admin' && r.status === 'approved'

  return (
    <div className="space-y-4">
      <PageHeader title={r.title}>
        {canReview && <Button size="sm" disabled={approve.isPending} onClick={() => approve.mutate()}>{t('common.approve')}</Button>}
        {canPromote && <Button size="sm" onClick={() => setModal('promote')}>{t('common.promote')}</Button>}
        {canReject && <Button size="sm" variant="destructive" onClick={() => setModal('reject')}>{t('common.reject')}</Button>}
      </PageHeader>
      <Alert variant="warning">
        <Info className="h-4 w-4" />
        <AlertDescription>{t('sigma.neverDeploys')}</AlertDescription>
      </Alert>
      <ErrorAlert error={approve.error} />
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <Badge variant={SIGMA_TONE[r.status]}>{r.status}</Badge>
        <span className="text-muted-foreground">{r.technique_id} · {t('sigma.generatedBy', { by: r.generated_by })}{r.reviewed_by ? t('sigma.reviewedBy', { by: r.reviewed_by }) : ''}</span>
        {r.pr_url && isHttpsUrl(r.pr_url) && (
          <Button asChild variant="link" size="sm" className="h-auto p-0">
            <a href={r.pr_url} target="_blank" rel="noopener noreferrer">
              {t('sigma.pullRequest')}
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </Button>
        )}
      </div>
      <Card>
        <CardHeader><CardTitle className="text-base">{t('sigma.ruleDraft')}</CardTitle></CardHeader>
        <CardContent><SigmaViewer yaml={r.sigma_yaml ?? ''} /></CardContent>
      </Card>
      <Dialog open={modal !== null} onOpenChange={(o) => { if (!o) { setModal(null); setText('') } }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{modal === 'reject' ? t('sigma.rejectTitle') : t('sigma.promoteTitle')}</DialogTitle>
            <DialogDescription>{modal === 'reject' ? t('sigma.reason') : t('sigma.prUrl')}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="t">{modal === 'reject' ? t('sigma.reason') : t('sigma.prUrl')}</Label>
            <Input id="t" value={text} onChange={(e) => setText(e.target.value)} maxLength={modal === 'reject' ? 1000 : 2000} autoFocus />
          </div>
          <ErrorAlert error={reject.error ?? promote.error} />
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => { setModal(null); setText('') }}>{t('common.cancel')}</Button>
            {modal === 'reject'
              ? <Button variant="destructive" disabled={!text.trim() || reject.isPending} onClick={() => reject.mutate()}>{t('common.reject')}</Button>
              : <Button disabled={!isHttpsUrl(text) || promote.isPending} onClick={() => promote.mutate()}>{t('common.promote')}</Button>}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
export default function Page() { return <Suspense fallback={<LoadingState />}><Detail /></Suspense> }

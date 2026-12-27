'use client'
import Link from 'next/link'
import { Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Info, TriangleAlert, XCircle } from 'lucide-react'
import { api } from '@/lib/api'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { PageHeader } from '@/components/page-header'
import { LoadingState } from '@/components/states'
import { ErrorAlert } from '@/components/error-alert'
import { StatusBadge, Timeline, VerdictBadge } from '@/components/campaign-status'
import { CampaignExecutionResultDetails } from '@/components/campaign-execution-result'
import { useSSE } from '@/lib/sse'
import { timeline } from '@/lib/reducers'
import { dt, seconds } from '@/lib/format'
import { useT } from '@/components/providers'

function Detail() {
  const t = useT()
  const id = useSearchParams().get('id')
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['campaign', id], queryFn: () => api.campaigns.get(id!), enabled: !!id })
  // Every SSE event invalidates the REST view so persisted data stays the source of truth.
  const live = useSSE(id, () => { qc.invalidateQueries({ queryKey: ['campaign', id] }) })

  if (!id) return <ErrorAlert error={new Error(t('campDetail.missingId'))} />
  if (q.isLoading) return <LoadingState />
  if (q.error || !q.data) return <ErrorAlert error={q.error} />
  const { campaign: c, execution_result, verdict, gaps, sigma_rules, approval } = q.data
  const status = live.status ?? c.status
  const v = live.verdict ?? c.verdict
  const mttd = live.mttd ?? c.mttd_seconds
  const steps = timeline({ ...live, status, verdict: v, gaps: gaps.length ? gaps.map((g) => ({ gap_type: g.gap_type, technique_id: g.technique_id })) : live.gaps,
    sigma: sigma_rules.length ? sigma_rules.map((r) => ({ sigma_rule_id: r.id, title: r.title, status: r.status })) : live.sigma, done: live.done || ['completed', 'aborted', 'error'].includes(c.status), t0: live.t0 ?? c.t0 })

  return (
    <div className="space-y-4">
      <PageHeader title={`${c.technique_id} on ${c.target_host}`}>
        <StatusBadge status={status} />
        <VerdictBadge verdict={v} />
      </PageHeader>
      <Card>
        <CardContent className="p-4"><Timeline steps={steps} /></CardContent>
      </Card>
      {status === 'planned' && approval?.status === 'pending' && (
        <Alert variant="warning">
          <TriangleAlert className="h-4 w-4" />
          <AlertDescription>
            {t('campDetail.waitingApproval')} — <Link href="/approvals/" className="underline underline-offset-4">{t('campDetail.seeApprovals')}</Link>.
          </AlertDescription>
        </Alert>
      )}
      {(approval?.status === 'rejected' || approval?.status === 'expired') && (
        <Alert variant="destructive">
          <XCircle className="h-4 w-4" />
          <AlertDescription>{t('campDetail.approvalSettled', { status: approval.status, reason: approval.reason ? `: ${approval.reason}` : '' })}</AlertDescription>
        </Alert>
      )}
      {v === 'detected' && (
        <Alert variant="success">
          <CheckCircle2 className="h-4 w-4" />
          <AlertDescription>{mttd !== null ? t('campDetail.detectedIn', { time: seconds(mttd) }) : t('campDetail.detected')}</AlertDescription>
        </Alert>
      )}
      {(v === 'miss' || v === 'partial') && (
        <Alert variant="destructive">
          <XCircle className="h-4 w-4" />
          <AlertDescription>{v === 'miss' ? t('campDetail.notDetected') : t('campDetail.partiallyDetected')} {t('campDetail.missTail')}</AlertDescription>
        </Alert>
      )}
      {v === 'inconclusive' && (
        <Alert variant="warning">
          <Info className="h-4 w-4" />
          <AlertDescription>{t('campDetail.inconclusive')}</AlertDescription>
        </Alert>
      )}
      <div className="grid gap-4 md:grid-cols-3">
        <Card className="md:col-span-2">
          <CardHeader><CardTitle className="text-base">{t('col.campaign')}</CardTitle></CardHeader>
          <CardContent>
            <dl className="grid grid-cols-2 gap-3 text-sm">
              {[[t('col.inject'), c.inject_id], [t('col.mode'), c.mode], [t('campDetail.initiatedBy'), c.initiated_by], [t('campDetail.authorizedBy'), c.authorized_by ?? '—'],
                ['T0', dt(c.t0)], [t('campDetail.expectedEnd'), dt(c.t_expected_end)], [t('col.created'), dt(c.created_at)], ['MTTD', seconds(mttd)]].map(([k, val]) => (
                <div key={k}><dt className="text-xs text-muted-foreground">{k}</dt><dd className="mt-0.5">{val}</dd></div>))}
            </dl>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-base">{t('campDetail.siemResult')}</CardTitle></CardHeader>
          <CardContent>
            {verdict ? (
              <dl className="space-y-2 text-sm">
                <div><dt className="text-xs text-muted-foreground">{t('col.verdict')}</dt><dd className="mt-0.5">{t(`verdict.${verdict.verdict}`)}</dd></div>
                <div><dt className="text-xs text-muted-foreground">{t('campDetail.matchingEvents')}</dt><dd className="mt-0.5">{verdict.events_found}</dd></div>
                <div><dt className="text-xs text-muted-foreground">{t('campDetail.queriedAt')}</dt><dd className="mt-0.5">{dt(verdict.t_queried)}</dd></div>
              </dl>
            ) : <p className="text-sm text-muted-foreground">{t('campDetail.noVerdict')}</p>}
          </CardContent>
        </Card>
      </div>
      <Card>
        <CardHeader><CardTitle className="text-base">{t('campDetail.executionResult')}</CardTitle></CardHeader>
        <CardContent><CampaignExecutionResultDetails result={execution_result} /></CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="text-base">{t('nav.gaps')}</CardTitle></CardHeader>
        <CardContent>
          {gaps.length === 0 ? <p className="text-sm text-muted-foreground">{t('common.none')}</p> : (
            <ul className="space-y-2 text-sm">
              {gaps.map((g) => <li key={g.id}><Badge variant="destructive">{t(`gap.${g.gap_type}`)}</Badge> <span className="text-muted-foreground">{g.description}</span></li>)}
            </ul>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="text-base">{t('campDetail.sigmaDrafts')}</CardTitle></CardHeader>
        <CardContent>
          {sigma_rules.length === 0 ? <p className="text-sm text-muted-foreground">{t('common.none')}</p> : (
            <ul className="space-y-2 text-sm">
              {sigma_rules.map((r) => (
                <li key={r.id}>
                  <Link href={`/sigma/detail/?id=${r.id}`} className="font-medium underline-offset-4 hover:underline">{r.title}</Link>{' '}
                  <Badge variant="secondary">{r.status}</Badge>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
export default function Page() { return <Suspense fallback={<LoadingState />}><Detail /></Suspense> }

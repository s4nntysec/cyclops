'use client'
import Link from 'next/link'
import { Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Info } from 'lucide-react'
import { api } from '@/lib/api'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PageHeader } from '@/components/page-header'
import { LoadingState } from '@/components/states'
import { ErrorAlert } from '@/components/error-alert'
import { MISSION_TONE } from '@/lib/tones'
import { dt } from '@/lib/format'
import { useUser } from '@/lib/user'
import { useT } from '@/components/providers'
import { MissionGraphView } from '@/components/mission-graph'

const UUID = /^[0-9a-f-]{36}$/i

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

function Detail() {
  const t = useT()
  const id = useSearchParams().get('id') ?? ''
  const qc = useQueryClient()
  const user = useUser()
  const q = useQuery({ queryKey: ['mission', id], enabled: UUID.test(id), queryFn: () => api.missions.get(id),
    refetchInterval: (query) => (query.state.data?.mission.status === 'running' ? 3_000 : false) })
  const graph = useQuery({ queryKey: ['mission-graph', id, q.data?.mission.updated_at, q.data?.steps.length], enabled: !!q.data, queryFn: () => api.missions.graph(id) })
  const abort = useMutation({ mutationFn: () => api.missions.abort(id), onSuccess: () => qc.invalidateQueries({ queryKey: ['mission', id] }) })
  if (!UUID.test(id)) return <ErrorAlert error={new Error(t('missionDetail.invalidId'))} />
  if (q.isLoading) return <LoadingState />
  if (!q.data) return <ErrorAlert error={q.error} />
  const { mission: m, steps, injects = [] } = q.data
  const canAbort = m.status === 'running' && (user?.role === 'operator' || user?.role === 'admin')
  const b = m.budget
  const abortConfirm = m.autonomous ? t('missionDetail.abortConfirmAutonomous') : t('missionDetail.abortConfirm')
  const stats: [string, React.ReactNode][] = [
    [t('col.steps'), `${m.usage.steps ?? 0} / ${b.max_steps ?? '–'}`],
    [t('missionDetail.plannerCalls'), `${m.usage.planner_calls ?? 0} / ${b.max_planner_calls ?? '–'}`],
    [t('missionDetail.rejected'), `${m.usage.rejected_decisions ?? 0}`],
    [t('missionDetail.maxBlast'), b.max_blast_radius ?? '–'],
    [t('missionDetail.llmTokens'), `${m.usage.tokens_total ?? 0} / ${b.max_tokens ?? '–'}`],
  ]
  if (m.autonomous) stats.push([t('missionDetail.generatedUsage'), `${m.usage.generated_injects ?? 0} / ${b.max_generated_injects ?? '–'}`])
  return (
    <div className="space-y-4">
      <PageHeader title={t('missionDetail.title')}>
        {canAbort && <Button variant="destructive" size="sm" disabled={abort.isPending} onClick={() => confirm(abortConfirm) && abort.mutate()}>{m.autonomous ? t('missionDetail.killSwitch') : t('common.abort')}</Button>}
      </PageHeader>
      <ErrorAlert error={abort.error} />
      <Card>
        <CardContent className="space-y-3 pt-6">
          <p className="text-base">{m.goal}</p>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-muted-foreground">
            <Badge variant={MISSION_TONE[m.status] ?? 'muted'}>{m.status}</Badge>
            {m.autonomous && <Badge variant="info">{t('missionDetail.autonomous')}</Badge>}
            <span>{t('missionDetail.host')} <span className="font-medium text-foreground">{m.target_host || t('missions.anyHost')}</span></span>
            <span>{m.mode}{m.dry_run ? t('missionDetail.dryRun') : ''}</span>
            <span>{t('missionDetail.plannerBy')} <span className="font-medium text-foreground">{m.planner}</span></span>
            <span>{t('missionDetail.byUser', { by: m.initiated_by })}</span>
            <span>{dt(m.created_at)}</span>
          </div>
          {m.stop_reason && <p className="text-sm">{t('missionDetail.stopped', { reason: m.stop_reason })}</p>}
          {m.usage.summary && <p className="text-sm text-muted-foreground">{t('missionDetail.summary', { summary: m.usage.summary })}</p>}
        </CardContent>
      </Card>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
        {stats.map(([k, v]) => (
          <Stat key={k} label={k} value={v} />))}
      </div>
      {m.status === 'running' && steps.some((s) => (s.action === 'run' || s.action === 'create_inject') && !s.outcome) && (
        <Alert variant="info">
          <Info className="h-4 w-4" />
          <AlertDescription>{t('missionDetail.stepInProgress')}</AlertDescription>
        </Alert>
      )}
      {m.autonomous && injects.length > 0 && (
        <Card>
          <CardHeader><CardTitle className="text-base">{t('missionDetail.generated')}</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <p className="text-xs text-muted-foreground">{t('missionDetail.autoRevokedNote')}</p>
            {injects.map((i) => (
              <div key={i.id} className="space-y-2 rounded-lg border p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-medium">{i.id}</span>
                  <span className="font-mono text-xs">{i.technique_id}</span>
                  <span className="text-xs text-muted-foreground">{i.technique_name}</span>
                  {i.auto_approved && <Badge variant="info">{t('missionDetail.autoApproved')}</Badge>}
                  {i.revoked && <Badge variant="warning">{t('missionDetail.revoked')}</Badge>}
                  <Badge variant={i.blast_radius === 'low' ? 'success' : i.blast_radius === 'medium' ? 'warning' : 'destructive'}>{i.blast_radius}</Badge>
                </div>
                <div className="text-xs text-muted-foreground">
                  {t('missionDetail.injectMeta', { technique: i.technique_id, platform: i.platform || 'any', interpreter: i.interpreter || '—' })}
                  {i.timeout_seconds ? ` · ${i.timeout_seconds}s` : ''}
                </div>
                {i.command && (
                  <details className="text-xs">
                    <summary className="cursor-pointer text-muted-foreground">{t('missionDetail.script')}</summary>
                    <pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap break-all rounded bg-muted p-2">{i.command}</pre>
                    {i.cleanup_command && (
                      <>
                        <div className="mt-2 text-muted-foreground">{t('missionDetail.cleanup')}</div>
                        <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-all rounded bg-muted p-2">{i.cleanup_command}</pre>
                      </>
                    )}
                  </details>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}
      {graph.data && graph.data.nodes.length > 1 && (
        <Card>
          <CardHeader><CardTitle className="text-base">{t('missionDetail.evidenceGraph')}</CardTitle></CardHeader>
          <CardContent><MissionGraphView graph={graph.data} /></CardContent>
        </Card>
      )}
      <Card>
        <CardHeader><CardTitle className="text-base">{t('missionDetail.decisions')}</CardTitle></CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-6">#</TableHead>
                <TableHead>{t('col.action')}</TableHead>
                <TableHead>{t('col.inject')}</TableHead>
                <TableHead>{t('col.why')}</TableHead>
                <TableHead>{t('col.outcome')}</TableHead>
                <TableHead className="pr-6">{t('col.campaign')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {steps.map((s) => (
                <TableRow key={s.seq}>
                  <TableCell className="pl-6 tabular-nums">{s.seq}</TableCell>
                  <TableCell>{s.action}</TableCell>
                  <TableCell className="font-mono text-xs">
                    {s.inject ? (
                      <div className="space-y-1">
                        <div>{s.inject.id}</div>
                        <div className="font-sans text-muted-foreground">{s.inject.technique_id} · {s.inject.platform || 'any'} · {s.inject.interpreter || '—'}</div>
                        <div className="flex flex-wrap gap-1">
                          {s.inject.auto_approved && <Badge variant="info">{t('missionDetail.autoApproved')}</Badge>}
                          {s.inject.revoked && <Badge variant="warning">{t('missionDetail.revoked')}</Badge>}
                        </div>
                        {s.inject.command && (
                          <details className="font-sans">
                            <summary className="cursor-pointer text-muted-foreground">{t('missionDetail.script')}</summary>
                            <pre className="mt-1 max-h-48 max-w-md overflow-auto whitespace-pre-wrap break-all rounded bg-muted p-2">{s.inject.command}</pre>
                          </details>
                        )}
                      </div>
                    ) : (s.inject_id ?? '—')}
                  </TableCell>
                  <TableCell className="max-w-md text-sm">{s.rationale}</TableCell>
                  <TableCell>{s.outcome ?? ((s.action === 'run' || s.action === 'create_inject') ? t('missionDetail.running') : '—')}</TableCell>
                  <TableCell className="pr-6">
                    {s.campaign_id ? <Link href={`/campaigns/detail/?id=${s.campaign_id}`} className="font-medium underline-offset-4 hover:underline">{t('common.open')}</Link> : '—'}
                  </TableCell>
                </TableRow>
              ))}
              {steps.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">{t('missionDetail.noDecisions')}</TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  )
}

export default function MissionDetail() { return <Suspense fallback={<LoadingState />}><Detail /></Suspense> }

'use client'
import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import { Info, TriangleAlert } from 'lucide-react'
import { api } from '@/lib/api'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { PageHeader } from '@/components/page-header'
import { LoadingState } from '@/components/states'
import { ErrorAlert } from '@/components/error-alert'
import { useT } from '@/components/providers'

const ALL = '__all__'

export default function NewCampaign() {
  const t = useT()
  const router = useRouter()
  const cat = useQuery({ queryKey: ['catalog'], queryFn: api.catalog.list, staleTime: 300_000 })
  const scope = useQuery({ queryKey: ['scope'], queryFn: api.scope.get, staleTime: 300_000 })
  const [tactic, setTactic] = useState('')
  const [injectId, setInjectId] = useState('')
  const [host, setHost] = useState('')
  const [mode, setMode] = useState<'execute' | 'measure'>('measure')
  const [dryRun, setDryRun] = useState(true)
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)

  const injects = useMemo(() => (cat.data?.items ?? []).filter((i) => i.approved && (!tactic || i.tactic === tactic)), [cat.data, tactic])
  const tactics = useMemo(() => [...new Set((cat.data?.items ?? []).filter((i) => i.approved).map((i) => i.tactic))].sort(), [cat.data])
  const inject = injects.find((i) => i.id === injectId)
  const hosts = scope.data?.canary_hosts ?? []
  const hostOK = hosts.includes(host)
  const needsApproval = !!inject && mode === 'execute' && !dryRun && inject.blast_radius !== 'low'

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!inject || !hostOK) return
    setBusy(true); setError(null)
    try {
      const r = await api.campaigns.create({ inject_id: inject.id, target_host: host, mode, dry_run: dryRun })
      router.push(`/campaigns/detail/?id=${r.campaign_id}`)
    } catch (err) { setError(err); setBusy(false) }
  }

  if (cat.isLoading || scope.isLoading) return <LoadingState />
  return (
    <div className="max-w-xl space-y-4">
      <PageHeader title={t('campaigns.new')} />
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('campaigns.new')}</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor="tac">{t('col.tactic')}</Label>
              <Select value={tactic || ALL} onValueChange={(v) => { setTactic(v === ALL ? '' : v); setInjectId('') }}>
                <SelectTrigger id="tac"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>{t('common.allTactics')}</SelectItem>
                  {tactics.map((tc) => <SelectItem key={tc} value={tc}>{tc}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="inj">{t('col.inject')}</Label>
              <Select value={injectId || undefined} onValueChange={setInjectId}>
                <SelectTrigger id="inj"><SelectValue placeholder={t('common.select')} /></SelectTrigger>
                <SelectContent>
                  {injects.map((i) => <SelectItem key={i.id} value={i.id}>{i.technique_id} — {i.technique_name} ({i.blast_radius})</SelectItem>)}
                </SelectContent>
              </Select>
              {inject && (
                <p className="text-xs text-muted-foreground">
                  {inject.description} {t('campNew.injectMeta', { events: inject.expected_event_ids.join(', '), window: inject.detection_window_seconds })}
                </p>
              )}
            </div>
            <div className="grid gap-2">
              <Label htmlFor="host">{t('campNew.targetHost')}</Label>
              <Select value={host || undefined} onValueChange={setHost}>
                <SelectTrigger id="host"><SelectValue placeholder={t('common.select')} /></SelectTrigger>
                <SelectContent>
                  {hosts.map((h) => <SelectItem key={h} value={h}>{h}</SelectItem>)}
                </SelectContent>
              </Select>
              {hosts.length === 0 && <p className="text-xs text-red-400">{t('campNew.noCanary')}</p>}
            </div>
            <div className="grid gap-2">
              <Label htmlFor="mode">{t('col.mode')}</Label>
              <Select value={mode} onValueChange={(v) => setMode(v as 'execute' | 'measure')}>
                <SelectTrigger id="mode"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="measure">{t('campNew.modeMeasure')}</SelectItem>
                  <SelectItem value="execute">{t('campNew.modeExecute')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-2">
              <Checkbox id="dry" checked={dryRun} onCheckedChange={(v) => setDryRun(v === true)} />
              <Label htmlFor="dry">{t('campNew.dryRun')}</Label>
            </div>
            {needsApproval && (
              <Alert variant="warning">
                <TriangleAlert className="h-4 w-4" />
                <AlertDescription>{t('campNew.needsApproval', { blast: inject?.blast_radius ?? '' })}</AlertDescription>
              </Alert>
            )}
            {mode === 'execute' && !dryRun && !needsApproval && inject && (
              <Alert variant="warning">
                <Info className="h-4 w-4" />
                <AlertDescription>{t('campNew.willExecute', { host: host || t('common.theHost') })}</AlertDescription>
              </Alert>
            )}
            <ErrorAlert error={error} />
            <Button type="submit" disabled={busy || !inject || !hostOK} className="w-fit">{t('campNew.create')}</Button>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}

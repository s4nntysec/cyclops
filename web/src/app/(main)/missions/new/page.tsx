'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import { TriangleAlert } from 'lucide-react'
import { api } from '@/lib/api'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { PageHeader } from '@/components/page-header'
import { LoadingState } from '@/components/states'
import { ErrorAlert } from '@/components/error-alert'
import { useT } from '@/components/providers'

export default function NewMission() {
  const t = useT()
  const router = useRouter()
  const scope = useQuery({ queryKey: ['scope'], queryFn: api.scope.get, staleTime: 300_000 })
  const [goal, setGoal] = useState('')
  const [host, setHost] = useState('')
  const [mode, setMode] = useState<'execute' | 'measure'>('execute')
  const [dry, setDry] = useState(true)
  const [autonomous, setAutonomous] = useState(false)
  const [blast, setBlast] = useState<'low' | 'medium' | 'high'>('low')
  const [steps, setSteps] = useState(5)
  const [minutes, setMinutes] = useState(60)
  const [repeats, setRepeats] = useState(1)
  const [generated, setGenerated] = useState(5)
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const hosts = scope.data?.canary_hosts ?? []
  const real = mode === 'execute' && !dry

  function toggleAutonomous(v: boolean) {
    setAutonomous(v)
    if (!v) {
      if (blast === 'high') setBlast('low')
      if (!host && hosts.length === 1) setHost(hosts[0])
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setError(null)
    try {
      const r = await api.missions.start({ goal, target_host: host, mode, dry_run: dry, autonomous,
        budget: { max_steps: steps, max_duration_seconds: minutes * 60, max_repeats_per_inject: repeats,
          max_blast_radius: blast, ...(autonomous ? { max_generated_injects: generated } : {}) } })
      router.push(`/missions/detail/?id=${r.mission_id}`)
    } catch (err) { setError(err); setBusy(false) }
  }

  if (scope.isLoading) return <LoadingState />
  if (scope.error) return <ErrorAlert error={scope.error} />
  return (
    <div className="max-w-xl space-y-4">
      <PageHeader title={t('missions.new')} />
      <Card>
        <CardHeader><CardTitle className="text-base">{t('missions.new')}</CardTitle></CardHeader>
        <CardContent>
          <form onSubmit={submit} className="space-y-4">
            <div className="flex items-start gap-2 rounded-lg border p-3">
              <Checkbox id="autonomous" checked={autonomous} onCheckedChange={(v) => toggleAutonomous(v === true)} />
              <div className="space-y-1">
                <Label htmlFor="autonomous">{t('missionNew.autonomous')}</Label>
                <p className="text-xs text-muted-foreground">{t('missionNew.autonomousHelp')}</p>
              </div>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="goal">{t('missionNew.goal')}</Label>
              <Textarea id="goal" className="min-h-20" maxLength={autonomous ? 4000 : 500} required value={goal} onChange={(e) => setGoal(e.target.value)}
                placeholder={t(autonomous ? 'missionNew.goalPlaceholderAutonomous' : 'missionNew.goalPlaceholder')} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="host">{t('missionNew.targetHost')}</Label>
              <Select value={host || (autonomous ? '__any__' : undefined)} onValueChange={(v) => setHost(v === '__any__' ? '' : v)}>
                <SelectTrigger id="host"><SelectValue placeholder={t('common.select')} /></SelectTrigger>
                <SelectContent>
                  {autonomous && <SelectItem value="__any__">{t('missionNew.anyHost')}</SelectItem>}
                  {hosts.map((h) => <SelectItem key={h} value={h}>{h}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="mode">{t('col.mode')}</Label>
              <Select value={mode} onValueChange={(v) => setMode(v as 'execute' | 'measure')}>
                <SelectTrigger id="mode"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="execute">{t('missionNew.modeExecute')}</SelectItem>
                  <SelectItem value="measure">{t('missionNew.modeMeasure')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-2">
              <Checkbox id="dry" checked={dry} onCheckedChange={(v) => setDry(v === true)} />
              <Label htmlFor="dry">{t('missionNew.dryRun')}</Label>
            </div>
            <fieldset className="space-y-3 rounded-lg border p-4">
              <legend className="px-1 text-sm text-muted-foreground">{t('missionNew.budget')}</legend>
              <div className="grid grid-cols-3 gap-3">
                <div className="grid gap-2"><Label htmlFor="steps">{t('missionNew.maxSteps')}</Label><Input id="steps" type="number" min={1} max={25} value={steps} onChange={(e) => setSteps(+e.target.value)} /></div>
                <div className="grid gap-2"><Label htmlFor="min">{t('missionNew.maxMinutes')}</Label><Input id="min" type="number" min={1} max={240} value={minutes} onChange={(e) => setMinutes(+e.target.value)} /></div>
                <div className="grid gap-2"><Label htmlFor="rep">{t('missionNew.repeats')}</Label><Input id="rep" type="number" min={1} max={3} value={repeats} onChange={(e) => setRepeats(+e.target.value)} /></div>
              </div>
              {autonomous && (
                <div className="grid gap-2">
                  <Label htmlFor="gen">{t('missionNew.generated')}</Label>
                  <Input id="gen" type="number" min={1} max={20} value={generated} onChange={(e) => setGenerated(+e.target.value)} />
                </div>
              )}
              <div className="grid gap-2">
                <Label htmlFor="blast">{t('missionNew.highestBlast')}</Label>
                <Select value={blast} onValueChange={(v) => setBlast(v as 'low' | 'medium' | 'high')}>
                  <SelectTrigger id="blast"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="low">{t('missionNew.blastLow')}</SelectItem>
                    <SelectItem value="medium">{t('missionNew.blastMedium')}</SelectItem>
                    {autonomous && <SelectItem value="high">{t('missionNew.blastHigh')}</SelectItem>}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">{t(autonomous ? 'missionNew.blastNoteAutonomous' : 'missionNew.blastNote')}</p>
              </div>
            </fieldset>
            {real && autonomous && (
              <Alert variant="warning">
                <TriangleAlert className="h-4 w-4" />
                <AlertDescription>{t('missionNew.willExecuteAutonomous')}</AlertDescription>
              </Alert>
            )}
            {real && !autonomous && (
              <Alert variant="warning">
                <TriangleAlert className="h-4 w-4" />
                <AlertDescription>{t('missionNew.willExecute', { host: host || t('common.theHost') })}</AlertDescription>
              </Alert>
            )}
            <ErrorAlert error={error} />
            <Button type="submit" disabled={busy || !goal.trim() || (!autonomous && !host)}>{t('missionNew.start')}</Button>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}

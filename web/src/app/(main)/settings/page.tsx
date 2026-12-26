'use client'
import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bot, Info, Loader2, PlugZap, TriangleAlert } from 'lucide-react'
import { api } from '@/lib/api'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { PageHeader } from '@/components/page-header'
import { LoadingState } from '@/components/states'
import { ErrorAlert } from '@/components/error-alert'
import { useUser } from '@/lib/user'
import { useT } from '@/components/providers'

function LLMSettingsCard() {
  const t = useT()
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['settings', 'llm'], queryFn: api.settings.llm })
  const [baseUrl, setBaseUrl] = useState('')
  const [model, setModel] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [timeout, setTimeout_] = useState('30')
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    if (!q.data || loaded) return
    setBaseUrl(q.data.base_url ?? '')
    setModel(q.data.model ?? '')
    setTimeout_(String(q.data.timeout_seconds ?? 30))
    setLoaded(true)
  }, [q.data, loaded])

  const save = useMutation({
    mutationFn: () => api.settings.saveLLM({
      base_url: baseUrl.trim(), model: model.trim(), timeout_seconds: Number(timeout) || 30,
      ...(apiKey.trim() ? { api_key: apiKey.trim() } : {}),
    }),
    onSuccess: () => {
      setApiKey('')
      qc.invalidateQueries({ queryKey: ['settings'] })
    },
  })
  const test = useMutation({
    mutationFn: () => api.settings.testLLM({
      base_url: baseUrl.trim(), model: model.trim(), timeout_seconds: Number(timeout) || 30,
      ...(apiKey.trim() ? { api_key: apiKey.trim() } : {}),
    }),
  })
  const clear = useMutation({
    mutationFn: () => api.settings.saveLLM({ base_url: '', model: '', timeout_seconds: 30 }),
    onSuccess: () => {
      setApiKey('')
      setBaseUrl('')
      setModel('')
      qc.invalidateQueries({ queryKey: ['settings'] })
    },
  })

  const s = q.data
  if (q.isLoading) return <LoadingState />
  if (q.error || !s) return <ErrorAlert error={q.error} />
  const sourceBadge = (
    <Badge variant={s.source === 'database' ? 'success' : s.source === 'deployment' ? 'info' : 'secondary'}>
      {t(`settings.llmSource.${s.source}`)}
    </Badge>
  )

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Bot className="h-4 w-4" aria-hidden />
              {t('settings.llm')}
            </CardTitle>
            <CardDescription>{t('settings.llmHint')}</CardDescription>
          </div>
          {sourceBadge}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <dl>
          <div className="flex justify-between gap-4 border-b py-2 text-sm last:border-b-0">
            <dt className="text-muted-foreground">{t('settings.llmCurrent')}</dt>
            <dd className="text-right font-mono text-xs leading-6">{s.planner}</dd>
          </div>
          {s.updated_at && (
            <div className="flex justify-between gap-4 border-b py-2 text-sm last:border-b-0">
              <dt className="text-muted-foreground">{t('settings.updatedBy')}</dt>
              <dd className="text-right">{s.updated_by}</dd>
            </div>
          )}
        </dl>

        <Separator />

        <div className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="llm-url">{t('settings.baseUrl')}</Label>
            <Input
              id="llm-url" placeholder="https://api.openai.com/v1" value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)} maxLength={512}
            />
            <p className="text-xs text-muted-foreground">{t('settings.llmUrlHint')}</p>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="llm-model">{t('settings.llmModel')}</Label>
            <Input
              id="llm-model" placeholder="gpt-4o-mini" value={model}
              onChange={(e) => setModel(e.target.value)} maxLength={200}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="llm-key">{t('settings.apiKey')}</Label>
            <Input
              id="llm-key" type="password" autoComplete="off" value={apiKey}
              onChange={(e) => setApiKey(e.target.value)} maxLength={512}
              placeholder={s.api_key_configured ? t('settings.llmKeyKeep') : 'sk-...'}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="llm-timeout">{t('settings.timeout')} (s)</Label>
            <Input
              id="llm-timeout" type="number" min={1} max={300} value={timeout}
              onChange={(e) => setTimeout_(e.target.value)}
            />
          </div>
        </div>

        {save.isSuccess && (
          <Alert variant="success"><Info className="h-4 w-4" /><AlertDescription>{t('settings.saved')}</AlertDescription></Alert>
        )}
        <ErrorAlert error={save.error} />

        {test.data && (
          <Alert variant={test.data.ok ? 'success' : 'destructive'}>
            {test.data.ok ? <PlugZap className="h-4 w-4" /> : <TriangleAlert className="h-4 w-4" />}
            <AlertDescription>
              {test.data.ok
                ? t('settings.llmTestOk', { ms: test.data.latency_ms, model: test.data.model })
                : t('settings.llmTestFail', { error: test.data.error ?? '' })}
            </AlertDescription>
          </Alert>
        )}
        <ErrorAlert error={test.error} />

        <div className="flex flex-wrap gap-2">
          <Button disabled={save.isPending} onClick={() => save.mutate()}>
            {save.isPending && <Loader2 className="h-4 w-4 animate-spin" />}{t('settings.save')}
          </Button>
          <Button variant="outline" disabled={test.isPending} onClick={() => test.mutate()}>
            {test.isPending && <Loader2 className="h-4 w-4 animate-spin" />}{t('settings.test')}
          </Button>
          {s.source === 'database' && (
            <Button variant="ghost" disabled={clear.isPending} onClick={() => clear.mutate()}>
              {t('settings.llmClear')}
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

export default function Settings() {
  const t = useT()
  const user = useUser()
  const q = useQuery({ queryKey: ['settings'], queryFn: api.settings.get, enabled: user?.role === 'admin' })
  const health = useMutation({ mutationFn: api.settings.health })
  if (user?.role !== 'admin') {
    return (
      <Alert variant="warning">
        <TriangleAlert className="h-4 w-4" />
        <AlertDescription>{t('settings.adminOnly')}</AlertDescription>
      </Alert>
    )
  }
  const s = q.data
  if (q.isLoading) return <LoadingState />
  if (q.error || !s) return <ErrorAlert error={q.error} />
  const row = (k: string, v: React.ReactNode) => (
    <div key={k} className="flex justify-between gap-4 border-b py-2 text-sm last:border-b-0">
      <dt className="text-muted-foreground">{k}</dt>
      <dd className="text-right">{v}</dd>
    </div>
  )
  return (
    <div className="space-y-4">
      <PageHeader title={t('nav.settings')} />
      <Alert variant="warning">
        <Info className="h-4 w-4" />
        <AlertDescription>{t('settings.readonly')}</AlertDescription>
      </Alert>
      <Tabs defaultValue="llm">
        <TabsList>
          <TabsTrigger value="llm">{t('settings.llm')}</TabsTrigger>
          <TabsTrigger value="connections">{t('settings.connections')}</TabsTrigger>
          <TabsTrigger value="scope">{t('settings.scope')}</TabsTrigger>
        </TabsList>
        <TabsContent value="llm">
          <LLMSettingsCard />
        </TabsContent>
        <TabsContent value="connections" className="space-y-4">
          <Card>
            <CardHeader><CardTitle className="text-base">OpenAEV</CardTitle></CardHeader>
            <CardContent>
              <dl>
                {row(t('settings.baseUrl'), s.openaev.base_url)}
                {row(t('settings.apiKey'), s.openaev.api_key_configured ? <Badge variant="success">{t('settings.configured')}</Badge> : <Badge variant="destructive">{t('settings.missing')}</Badge>)}
                {row(t('settings.timeout'), `${s.openaev.timeout_seconds}s`)}
                {row(t('settings.maxRetries'), s.openaev.max_retries)}
                {row(t('settings.commandContract'), s.openaev.command_contract_configured ? <Badge variant="success">{t('settings.configured')}</Badge> : <Badge variant="destructive">{t('settings.missing')}</Badge>)}
              </dl>
            </CardContent>
          </Card>
          {s.autonomous && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">{t('settings.autonomous')}</CardTitle>
                <CardDescription>{t('settings.autonomousHint')}</CardDescription>
              </CardHeader>
              <CardContent>
                <dl>
                  {row(t('settings.autonomous'), s.autonomous.enabled ? <Badge variant="success">{t('settings.yes')}</Badge> : <Badge variant="secondary">{t('settings.no')}</Badge>)}
                  {row(t('settings.autoApprove'), s.autonomous.auto_approve ? <Badge variant="success">{t('settings.yes')}</Badge> : <Badge variant="secondary">{t('settings.no')}</Badge>)}
                  {row(t('settings.commandContract'), s.autonomous.command_contract_configured ? <Badge variant="success">{t('settings.configured')}</Badge> : <Badge variant="destructive">{t('settings.missing')}</Badge>)}
                  {row(t('settings.generatedLimit'), s.autonomous.max_generated_injects)}
                  {row(t('settings.scriptBytes'), s.autonomous.max_script_bytes)}
                  {row(t('settings.timeoutSeconds'), s.autonomous.max_timeout_seconds)}
                </dl>
              </CardContent>
            </Card>
          )}
          <Card>
            <CardHeader><CardTitle className="text-base">FortiSIEM</CardTitle></CardHeader>
            <CardContent>
              <dl>
                {row(t('settings.baseUrl'), s.siem.base_url)}
                {row(t('settings.user'), s.siem.username)}
                {row(t('settings.pwd'), s.siem.password_configured ? <Badge variant="success">{t('settings.configured')}</Badge> : <Badge variant="destructive">{t('settings.missing')}</Badge>)}
                {row(t('settings.timeout'), `${s.siem.timeout_seconds}s`)}
                {row(t('settings.rateLimit'), `${s.siem.rate_limit_rps} req/s`)}
              </dl>
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle className="text-base">{t('settings.connectivity')}</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <Button disabled={health.isPending} onClick={() => health.mutate()}>{t('settings.testConnections')}</Button>
              <ErrorAlert error={health.error} />
              {health.data && (
                <ul className="space-y-2 text-sm">
                  {Object.entries(health.data).map(([k, v]) => (
                    <li key={k} className="flex flex-wrap items-center gap-2">
                      <Badge variant={v.ok ? 'success' : 'destructive'}>{v.ok ? t('settings.ok') : t('settings.failed')}</Badge>
                      <span>{k}</span>
                      {v.error && <span className="text-muted-foreground">{t('settings.seeServerLogs', { error: v.error })}</span>}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="scope">
          <Card>
            <CardHeader><CardTitle className="text-base">{t('settings.canaryScope')}</CardTitle></CardHeader>
            <CardContent>
              <dl>
                {row(t('settings.hosts'), s.scope.canary_hosts.join(', ') || '—')}
                {row(t('settings.users'), s.scope.canary_users.join(', ') || '—')}
                {row(t('settings.maxEvents'), s.scope.max_events_per_campaign)}
              </dl>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  )
}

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
import type { Settings } from '@/lib/types'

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

type SettingsDraft = {
  openaev: {
    base_url: string; api_key: string; timeout_seconds: number; max_retries: number; command_contract_id: string
  }
  siem: { base_url: string; username: string; password: string; timeout_seconds: number; rate_limit_rps: number }
  scope: { canary_hosts: string; canary_users: string; max_events_per_campaign: number }
}

function settingsDraft(s: Settings): SettingsDraft {
  return {
    openaev: {
      base_url: s.openaev.base_url, api_key: '', timeout_seconds: s.openaev.timeout_seconds,
      max_retries: s.openaev.max_retries, command_contract_id: s.openaev.command_contract_id,
    },
    siem: {
      base_url: s.siem.base_url, username: s.siem.username, password: '',
      timeout_seconds: s.siem.timeout_seconds, rate_limit_rps: s.siem.rate_limit_rps,
    },
    scope: {
      canary_hosts: s.scope.canary_hosts.join(', '), canary_users: s.scope.canary_users.join(', '),
      max_events_per_campaign: s.scope.max_events_per_campaign,
    },
  }
}

function splitSettingsList(value: string) {
  return value.split(/[,\n]/).map((item) => item.trim()).filter(Boolean)
}

export default function Settings() {
  const t = useT()
  const user = useUser()
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['settings'], queryFn: api.settings.get, enabled: user?.role === 'admin' })
  const health = useMutation({ mutationFn: api.settings.health })
  const [draft, setDraft] = useState<SettingsDraft | null>(null)
  const [restartNotice, setRestartNotice] = useState(false)

  useEffect(() => {
    if (q.data && !draft) setDraft(settingsDraft(q.data))
  }, [q.data, draft])

  const save = useMutation({
    mutationFn: () => {
      if (!draft) throw new Error('Settings are not loaded')
      return api.settings.save({
        openaev: {
          base_url: draft.openaev.base_url.trim(), timeout_seconds: draft.openaev.timeout_seconds,
          max_retries: draft.openaev.max_retries, command_contract_id: draft.openaev.command_contract_id.trim(),
          ...(draft.openaev.api_key.trim() ? { api_key: draft.openaev.api_key.trim() } : {}),
        },
        siem: {
          base_url: draft.siem.base_url.trim(), username: draft.siem.username.trim(),
          timeout_seconds: draft.siem.timeout_seconds, rate_limit_rps: draft.siem.rate_limit_rps,
          ...(draft.siem.password.trim() ? { password: draft.siem.password.trim() } : {}),
        },
        scope: {
          canary_hosts: splitSettingsList(draft.scope.canary_hosts),
          canary_users: splitSettingsList(draft.scope.canary_users),
          max_events_per_campaign: draft.scope.max_events_per_campaign,
        },
      })
    },
    onSuccess: (saved) => {
      setDraft(settingsDraft(saved))
      setRestartNotice(true)
      qc.setQueryData(['settings'], saved)
    },
  })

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
  if (!draft) return <LoadingState />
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
        <AlertDescription>{t('settings.restartNotice')}</AlertDescription>
      </Alert>
      {restartNotice && (
        <Alert variant="success">
          <Info className="h-4 w-4" />
          <AlertDescription>{t('settings.savedRestart')}</AlertDescription>
        </Alert>
      )}
      <ErrorAlert error={save.error} />
      <Tabs defaultValue="llm">
        <TabsList className="grid h-auto w-full grid-cols-3 sm:inline-grid sm:w-auto sm:grid-cols-none">
          <TabsTrigger value="llm" className="whitespace-normal px-2 text-xs leading-tight sm:px-3 sm:text-sm">{t('settings.llm')}</TabsTrigger>
          <TabsTrigger value="connections" className="whitespace-normal px-2 text-xs leading-tight sm:px-3 sm:text-sm">{t('settings.connections')}</TabsTrigger>
          <TabsTrigger value="scope" className="whitespace-normal px-2 text-xs leading-tight sm:px-3 sm:text-sm">{t('settings.scope')}</TabsTrigger>
        </TabsList>
        <TabsContent value="llm">
          <LLMSettingsCard />
        </TabsContent>
        <TabsContent value="connections" className="space-y-4">
          <Card>
            <CardHeader><CardTitle className="text-base">OpenAEV</CardTitle></CardHeader>
            <CardContent className="grid gap-4">
              <div className="grid gap-2">
                <Label htmlFor="settings-openaev-url">{t('settings.baseUrl')}</Label>
                <Input id="settings-openaev-url" value={draft.openaev.base_url} maxLength={2048}
                  onChange={(e) => setDraft({ ...draft, openaev: { ...draft.openaev, base_url: e.target.value } })} />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="settings-openaev-key">{t('settings.apiKey')}</Label>
                <Input id="settings-openaev-key" type="password" autoComplete="new-password" value={draft.openaev.api_key}
                  placeholder={s.openaev.api_key_configured ? t('settings.secretKeep') : ''}
                  onChange={(e) => setDraft({ ...draft, openaev: { ...draft.openaev, api_key: e.target.value } })} />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid gap-2">
                  <Label htmlFor="settings-openaev-timeout">{t('settings.timeout')} (s)</Label>
                  <Input id="settings-openaev-timeout" type="number" min={1} max={300} value={draft.openaev.timeout_seconds}
                    onChange={(e) => setDraft({ ...draft, openaev: { ...draft.openaev, timeout_seconds: Number(e.target.value) } })} />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="settings-openaev-retries">{t('settings.maxRetries')}</Label>
                  <Input id="settings-openaev-retries" type="number" min={0} max={10} value={draft.openaev.max_retries}
                    onChange={(e) => setDraft({ ...draft, openaev: { ...draft.openaev, max_retries: Number(e.target.value) } })} />
                </div>
              </div>
              <div className="grid gap-2">
                <Label htmlFor="settings-command-contract">{t('settings.commandContract')}</Label>
                <Input id="settings-command-contract" value={draft.openaev.command_contract_id} maxLength={36}
                  placeholder="00000000-0000-0000-0000-000000000000"
                  onChange={(e) => setDraft({ ...draft, openaev: { ...draft.openaev, command_contract_id: e.target.value } })} />
              </div>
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
            <CardContent className="grid gap-4">
              <div className="grid gap-2">
                <Label htmlFor="settings-siem-url">{t('settings.baseUrl')}</Label>
                <Input id="settings-siem-url" value={draft.siem.base_url} maxLength={2048}
                  onChange={(e) => setDraft({ ...draft, siem: { ...draft.siem, base_url: e.target.value } })} />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="settings-siem-user">{t('settings.user')}</Label>
                <Input id="settings-siem-user" value={draft.siem.username} maxLength={256}
                  onChange={(e) => setDraft({ ...draft, siem: { ...draft.siem, username: e.target.value } })} />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="settings-siem-password">{t('settings.pwd')}</Label>
                <Input id="settings-siem-password" type="password" autoComplete="new-password" value={draft.siem.password}
                  placeholder={s.siem.password_configured ? t('settings.secretKeep') : ''}
                  onChange={(e) => setDraft({ ...draft, siem: { ...draft.siem, password: e.target.value } })} />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid gap-2">
                  <Label htmlFor="settings-siem-timeout">{t('settings.timeout')} (s)</Label>
                  <Input id="settings-siem-timeout" type="number" min={1} max={300} value={draft.siem.timeout_seconds}
                    onChange={(e) => setDraft({ ...draft, siem: { ...draft.siem, timeout_seconds: Number(e.target.value) } })} />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="settings-siem-rate">{t('settings.rateLimit')} (req/s)</Label>
                  <Input id="settings-siem-rate" type="number" min={0} max={1000} step={0.1} value={draft.siem.rate_limit_rps}
                    onChange={(e) => setDraft({ ...draft, siem: { ...draft.siem, rate_limit_rps: Number(e.target.value) } })} />
                </div>
              </div>
            </CardContent>
          </Card>
          <Button disabled={save.isPending || s.read_only} onClick={() => save.mutate()}>
            {save.isPending && <Loader2 className="h-4 w-4 animate-spin" />}{t('settings.save')}
          </Button>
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
            <CardContent className="grid gap-4">
              <div className="grid gap-2">
                <Label htmlFor="settings-scope-hosts">{t('settings.hosts')}</Label>
                <Input id="settings-scope-hosts" value={draft.scope.canary_hosts}
                  onChange={(e) => setDraft({ ...draft, scope: { ...draft.scope, canary_hosts: e.target.value } })} />
                <p className="text-xs text-muted-foreground">{t('settings.hostsHint')}</p>
              </div>
              <div className="grid gap-2">
                <Label htmlFor="settings-scope-users">{t('settings.users')}</Label>
                <Input id="settings-scope-users" value={draft.scope.canary_users}
                  onChange={(e) => setDraft({ ...draft, scope: { ...draft.scope, canary_users: e.target.value } })} />
                <p className="text-xs text-muted-foreground">{t('settings.usersHint')}</p>
              </div>
              <div className="grid gap-2">
                <Label htmlFor="settings-max-events">{t('settings.maxEvents')}</Label>
                <Input id="settings-max-events" type="number" min={1} max={100000}
                  value={draft.scope.max_events_per_campaign}
                  onChange={(e) => setDraft({ ...draft, scope: { ...draft.scope, max_events_per_campaign: Number(e.target.value) } })} />
              </div>
            </CardContent>
          </Card>
          <Button className="mt-4" disabled={save.isPending || s.read_only} onClick={() => save.mutate()}>
            {save.isPending && <Loader2 className="h-4 w-4 animate-spin" />}{t('settings.save')}
          </Button>
        </TabsContent>
      </Tabs>
    </div>
  )
}

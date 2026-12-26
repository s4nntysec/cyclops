'use client'
import Link from 'next/link'
import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Info } from 'lucide-react'
import { api } from '@/lib/api'
import type { Contract } from '@/lib/types'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PageHeader } from '@/components/page-header'
import { EmptyState, LoadingState } from '@/components/states'
import { ErrorAlert } from '@/components/error-alert'
import { useT } from '@/components/providers'
import { useUser } from '@/lib/user'

const TACTICS = ['initial_access', 'execution', 'persistence', 'privilege_escalation', 'defense_evasion', 'credential_access',
  'discovery', 'lateral_movement', 'collection', 'command_and_control', 'exfiltration', 'impact']

function NewInject({ contracts, onDone }: { contracts: Contract[]; onDone: () => void }) {
  const t = useT()
  const [f, setF] = useState({ id: '', technique_id: '', technique_name: '', tactic: 'discovery', description: '', events: '',
    window: 120, blast: 'low' as 'low' | 'medium', contract: '', platform: 'linux' })
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }))
  const create = useMutation({
    mutationFn: () => api.catalog.create({ id: f.id.trim(), technique_id: f.technique_id.trim(), technique_name: f.technique_name.trim(), tactic: f.tactic,
      description: f.description.trim(), expected_event_ids: f.events.split(',').map((x) => x.trim()).filter(Boolean),
      detection_window_seconds: f.window, blast_radius: f.blast, injector_contract_id: f.contract, platform: f.platform }),
    onSuccess: onDone,
  })
  const picked = contracts.find((c) => c.id === f.contract)
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t('injects.new')}</CardTitle>
      </CardHeader>
      <CardContent>
        <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); create.mutate() }}>
          <div className="grid gap-2 sm:col-span-2">
            <Label htmlFor="contract">{t('injects.contract')}</Label>
            <Select value={f.contract || undefined} onValueChange={(v) => set('contract', v)}>
              <SelectTrigger id="contract"><SelectValue placeholder={t('common.select')} /></SelectTrigger>
              <SelectContent>
                {contracts.filter((c) => c.executable).map((c) => (
                  <SelectItem key={c.id} value={c.id}>{c.label} — {(c.platforms ?? []).join('/')}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">{t('injects.contractHelp')}{picked ? '' : t('injects.onlyExecutable')}</p>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="iid">{t('injects.id')}</Label>
            <Input id="iid" required placeholder="linux-enum-accounts" value={f.id} onChange={(e) => set('id', e.target.value)} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="tid">{t('injects.techniqueId')}</Label>
            <Input id="tid" required placeholder="T1087.001" value={f.technique_id} onChange={(e) => set('technique_id', e.target.value)} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="tn">{t('injects.techniqueName')}</Label>
            <Input id="tn" required value={f.technique_name} onChange={(e) => set('technique_name', e.target.value)} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="tac">{t('col.tactic')}</Label>
            <Select value={f.tactic} onValueChange={(v) => set('tactic', v)}>
              <SelectTrigger id="tac"><SelectValue /></SelectTrigger>
              <SelectContent>
                {TACTICS.map((tc) => <SelectItem key={tc} value={tc}>{tc}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2 sm:col-span-2">
            <Label htmlFor="desc">{t('injects.description')}</Label>
            <Input id="desc" maxLength={500} value={f.description} onChange={(e) => set('description', e.target.value)} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="ev">{t('injects.expectedEvents')}</Label>
            <Input id="ev" required placeholder="4688, 1" value={f.events} onChange={(e) => set('events', e.target.value)} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="win">{t('injects.window')}</Label>
            <Input id="win" type="number" min={30} value={f.window} onChange={(e) => set('window', +e.target.value)} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="pf">{t('injects.targetOs')}</Label>
            <Select value={f.platform} onValueChange={(v) => set('platform', v)}>
              <SelectTrigger id="pf"><SelectValue /></SelectTrigger>
              <SelectContent>
                {['linux', 'windows', 'macos', 'any'].map((p) => <SelectItem key={p} value={p}>{p}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="bl">{t('injects.blast')}</Label>
            <Select value={f.blast} onValueChange={(v) => set('blast', v as 'low' | 'medium')}>
              <SelectTrigger id="bl"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="low">low</SelectItem>
                <SelectItem value="medium">{t('injects.blastMedium')}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-3 sm:col-span-2">
            <Alert variant="info">
              <Info className="h-4 w-4" />
              <AlertDescription>{t('injects.startUnapproved')}</AlertDescription>
            </Alert>
            <ErrorAlert error={create.error} />
            <Button type="submit" disabled={create.isPending || !f.contract}>{t('injects.create')}</Button>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}

export default function Injects() {
  const t = useT()
  const user = useUser()
  const qc = useQueryClient()
  const [adding, setAdding] = useState(false)
  const [missionFilter, setMissionFilter] = useState('all')
  const cat = useQuery({ queryKey: ['catalog'], queryFn: api.catalog.list })
  const contracts = useQuery({ queryKey: ['contracts'], queryFn: api.catalog.contracts, enabled: adding, staleTime: 300_000, retry: false })
  const refresh = () => { qc.invalidateQueries({ queryKey: ['catalog'] }); setAdding(false) }
  const act = useMutation({ mutationFn: async (a: { op: 'approve' | 'revoke' | 'remove'; id: string }) => { await api.catalog[a.op](a.id) }, onSuccess: refresh })
  const canCreate = user?.role === 'operator' || user?.role === 'admin'
  const canReview = user?.role === 'reviewer' || user?.role === 'admin'
  const items = useMemo(() => [...(cat.data?.items ?? [])].sort((a, b) => a.tactic.localeCompare(b.tactic) || a.id.localeCompare(b.id)), [cat.data])
  const missionIds = useMemo(() => Array.from(new Set(items.filter((i) => i.source === 'agent' && i.mission_id).map((i) => i.mission_id as string))), [items])
  const shown = useMemo(() => missionFilter === 'all' ? items : items.filter((i) => i.mission_id === missionFilter), [items, missionFilter])
  const missionIdOf = (id: string) => { const m = id.match(/^agent:(.+)$/); return m ? m[1] : '' }
  return (
    <div className="space-y-4">
      <PageHeader title={t('nav.injects')}>
        {canCreate && (
          <Button size="sm" variant={adding ? 'outline' : 'default'} onClick={() => setAdding((v) => !v)}>
            {adding ? t('common.close') : t('injects.new')}
          </Button>
        )}
      </PageHeader>
      {adding && (contracts.isLoading ? <LoadingState /> : contracts.error ? <ErrorAlert error={contracts.error} /> : <NewInject contracts={contracts.data?.items ?? []} onDone={refresh} />)}
      <ErrorAlert error={act.error ?? cat.error} />
      {missionIds.length > 0 && (
        <div className="flex items-center gap-2">
          <Label htmlFor="mission-filter" className="text-sm text-muted-foreground">{t('injects.missionFilter')}</Label>
          <Select value={missionFilter} onValueChange={setMissionFilter}>
            <SelectTrigger id="mission-filter" className="w-64"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('injects.allMissions')}</SelectItem>
              {missionIds.map((id) => <SelectItem key={id} value={id}>{id}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      )}
      {cat.isLoading ? <LoadingState /> : shown.length === 0 ? <EmptyState title={t('injects.empty')} /> : (
        <Card>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-6">{t('injects.id')}</TableHead>
                  <TableHead>{t('col.technique')}</TableHead>
                  <TableHead>{t('col.tactic')}</TableHead>
                  <TableHead>{t('col.blast')}</TableHead>
                  <TableHead>{t('col.status')}</TableHead>
                  <TableHead>{t('col.os')}</TableHead>
                  <TableHead>{t('col.runsOn')}</TableHead>
                  <TableHead>{t('col.source')}</TableHead>
                  <TableHead className="pr-6" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map((i) => (
                  <TableRow key={i.id}>
                    <TableCell className="pl-6 font-mono text-xs">{i.id}</TableCell>
                    <TableCell>
                      <span className="font-mono">{i.technique_id}</span>{' '}
                      <span className="text-muted-foreground">{i.technique_name}</span>
                      {i.source === 'agent' && i.command && (
                        <details className="mt-1 text-xs text-muted-foreground">
                          <summary className="cursor-pointer">{t('injects.command')}</summary>
                          <pre className="mt-1 max-h-40 max-w-md overflow-auto whitespace-pre-wrap break-all rounded bg-muted p-2 text-foreground">{i.command}</pre>
                          {i.cleanup_command && (
                            <>
                              <div className="mt-1">{t('injects.cleanup')}</div>
                              <pre className="mt-1 max-h-32 max-w-md overflow-auto whitespace-pre-wrap break-all rounded bg-muted p-2 text-foreground">{i.cleanup_command}</pre>
                            </>
                          )}
                          <p className="mt-1">{t('injects.agentNote')}</p>
                        </details>
                      )}
                    </TableCell>
                    <TableCell>{i.tactic}</TableCell>
                    <TableCell>
                      <Badge variant={i.blast_radius === 'low' ? 'success' : i.blast_radius === 'medium' ? 'warning' : 'destructive'}>
                        {i.blast_radius}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      {i.source === 'agent' && i.revoked
                        ? <Badge variant="warning">{t('injects.revoked')}</Badge>
                        : i.approved
                          ? <Badge variant="success">{i.source === 'agent' ? t('injects.autoApproved') : i.approved_by ? t('injects.approvedBy', { by: i.approved_by }) : t('injects.approved')}</Badge>
                          : <Badge variant="warning">{t('injects.pending')}</Badge>}
                    </TableCell>
                    <TableCell className="text-xs">{i.platform || 'any'}</TableCell>
                    <TableCell className="text-xs">{i.executable ? t('injects.runsContract') : t('injects.notMapped')}</TableCell>
                    <TableCell className="text-xs">
                      {i.source === 'custom' && t('injects.custom', { by: i.created_by ?? '' })}
                      {i.source === 'file' && t('injects.catalogFile')}
                      {i.source === 'agent' && (
                        i.mission_id
                          ? <Link href={`/missions/detail/?id=${i.mission_id}`} className="underline-offset-4 hover:underline">{t('injects.agent', { id: i.mission_id.slice(0, 8) })}</Link>
                          : t('injects.agent', { id: i.created_by ? missionIdOf(i.created_by).slice(0, 8) : '' })
                      )}
                    </TableCell>
                    <TableCell className="space-x-2 whitespace-nowrap pr-6">
                      {i.source === 'custom' && canReview && !i.approved && i.created_by !== user?.username && (
                        <Button size="sm" disabled={act.isPending} onClick={() => act.mutate({ op: 'approve', id: i.id })}>{t('common.approve')}</Button>
                      )}
                      {(i.source === 'custom' || i.source === 'agent') && canReview && i.approved && (
                        <Button size="sm" variant="outline" disabled={act.isPending} onClick={() => act.mutate({ op: 'revoke', id: i.id })}>{t('common.revoke')}</Button>
                      )}
                      {(i.source === 'custom' || i.source === 'agent') && user?.role === 'admin' && (
                        <Button size="sm" variant="destructive" disabled={act.isPending} onClick={() => confirm(t('injects.deleteConfirm', { id: i.id })) && act.mutate({ op: 'remove', id: i.id })}>{t('common.delete')}</Button>
                      )}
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

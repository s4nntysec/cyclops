'use client'
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Download } from 'lucide-react'
import { api } from '@/lib/api'
import { buildHostMatrix } from '@/lib/coverage'
import type { CellState } from '@/lib/types'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { PageHeader } from '@/components/page-header'
import { EmptyState, LoadingState } from '@/components/states'
import { ErrorAlert } from '@/components/error-alert'
import { cn } from '@/lib/utils'
import { useT } from '@/components/providers'

const COLOR: Record<CellState, string> = {
  tested_detected: 'border-emerald-500/30 bg-emerald-500/15',
  fixed: 'border-emerald-500/30 border-dashed bg-emerald-500/10',
  tested_gap: 'border-red-500/30 bg-red-500/15',
  stale: 'border-amber-500/30 bg-amber-500/15',
  untested: 'border-border bg-muted/50',
}
const when = (iso?: string) => (iso ? new Date(iso).toLocaleString() : '—')

export default function Coverage() {
  const t = useT()
  const q = useQuery({ queryKey: ['coverage'], queryFn: () => api.coverage.get(), refetchInterval: 30_000 })
  const [picked, setPicked] = useState<string | null>(null)
  const hosts = q.data?.hosts ?? []
  const host = hosts.find((h) => h.host === picked) ?? hosts[0]
  const cols = useMemo(() => buildHostMatrix(host?.cells ?? [], q.data?.tactics ?? []), [host, q.data])
  if (q.isLoading) return <LoadingState />
  return (
    <div className="space-y-4">
      <PageHeader title={t('nav.coverage')}>
        {host && (
          <Button asChild variant="outline" size="sm">
            <a href={`/api/v1/coverage/export?host=${encodeURIComponent(host.host)}`} download>
              <Download className="h-4 w-4" />{t('coverage.exportStix')}
            </a>
          </Button>
        )}
      </PageHeader>
      <ErrorAlert error={q.error} />
      {hosts.length === 0 && !q.error && <EmptyState title={t('coverage.noHosts')} />}
      {hosts.length > 0 && (
        <Tabs value={host?.host ?? ''} onValueChange={setPicked}>
          <TabsList className="h-auto w-full flex-wrap justify-start gap-1">
            {hosts.map((h) => (
              <TabsTrigger key={h.host} value={h.host} className="gap-2">
                <span className="font-mono text-xs">{h.host}</span>
                <span className="text-xs text-muted-foreground">{h.summary.coverage_pct}% · {t('coverage.openN', { n: h.summary.open })}</span>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      )}
      {host && (
        <Card>
          <CardContent className="space-y-4 pt-6">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
              {(Object.keys(COLOR) as CellState[]).map((s) => (
                <span key={s} className="flex items-center gap-1.5">
                  <span className={cn('h-3 w-3 rounded border', COLOR[s])} />{t(`cell.${s}`)}
                </span>
              ))}
              <span className="ml-auto">
                {t('coverage.cellsSummary', { platform: host.platform || t('common.unknownPlatform'), total: host.summary.total, pct: host.summary.coverage_pct })}
              </span>
            </div>
            {cols.length === 0 ? <p className="text-sm text-muted-foreground">{t('coverage.noInjects')}</p> : (
              <div className="grid gap-3 overflow-x-auto pb-1" style={{ gridTemplateColumns: `repeat(${cols.length}, minmax(10rem, 1fr))` }}>
                {cols.map((col) => (
                  <div key={col.tactic} className="space-y-1.5">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{col.tactic.replaceAll('_', ' ')}</h3>
                    {col.techniques.map((tech) => (
                      <Tooltip key={tech.technique_id}>
                        <TooltipTrigger asChild>
                          <div
                            className={cn('rounded-md border p-2 text-xs', COLOR[tech.state], tech.open && 'ring-1 ring-ring')}
                          >
                            <div className="font-mono">{tech.technique_id}</div>
                            <div className="truncate">{tech.name}</div>
                            <div className="mt-1 flex flex-wrap gap-1">
                              {tech.cells.map((c) => (
                                <span key={c.data_source} className={cn('rounded border px-1 text-[10px]', COLOR[c.state])}>
                                  {c.data_source}
                                  <span className="sr-only">: {t(`cell.${c.state}`)}</span>
                                </span>
                              ))}
                            </div>
                          </div>
                        </TooltipTrigger>
                        <TooltipContent className="max-w-xs whitespace-pre-line">
                          {tech.cells.map((c) => `${c.data_source}: ${t(`cell.${c.state}`)}${c.last_tested ? t('coverage.testedAt', { when: when(c.last_tested) }) : ''}${c.state === 'tested_detected' || c.state === 'fixed' ? t('coverage.validUntil', { when: when(c.next_due) }) : ''}`).join('\n')}
                        </TooltipContent>
                      </Tooltip>
                    ))}
                  </div>
                ))}
              </div>
            )}
            <p className="text-xs text-muted-foreground">{t('coverage.help')}</p>
          </CardContent>
        </Card>
      )}
    </div>
  )
}

'use client'
import Link from 'next/link'
import type { MatrixColumn, Cell } from '@/lib/matrix'
import { seconds } from '@/lib/format'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useT } from './providers'

const COLOR: Record<Cell, string> = {
  detected: 'border-emerald-500/30 bg-emerald-500/15 hover:bg-emerald-500/25',
  partial: 'border-amber-500/30 bg-amber-500/15 hover:bg-amber-500/25',
  miss: 'border-red-500/30 bg-red-500/15 hover:bg-red-500/25',
  untested: 'border-border bg-muted/50',
}
const LABEL: Record<Cell, string> = { detected: 'Detected', partial: 'Partial', miss: 'Miss', untested: 'Not tested' }

export function AttackMatrix({ columns }: { columns: MatrixColumn[] }) {
  const t = useT()
  if (columns.length === 0) return <p className="text-sm text-muted-foreground">{t('common.noData')}</p>
  return (
    <div className="grid gap-3 overflow-x-auto pb-1" style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(9rem, 1fr))` }}>
      {columns.map((col) => (
        <div key={col.tactic} className="space-y-1.5">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{col.tactic.replaceAll('_', ' ')}</h3>
          {col.techniques.map((tech) => {
            const tip = `${tech.technique_id} — ${tech.name}\n${LABEL[tech.cell]}${tech.mttd !== null ? ` · MTTD ${seconds(tech.mttd)}` : ''}`
            const cls = `block rounded-md border p-2 text-xs transition-colors ${COLOR[tech.cell]}`
            const body = (
              <>
                <div className="font-mono">{tech.technique_id}</div>
                <div className="truncate">{tech.name}</div>
                <span className="sr-only">{LABEL[tech.cell]}</span>
              </>
            )
            return (
              <Tooltip key={tech.technique_id}>
                <TooltipTrigger asChild>
                  {tech.last_campaign ? (
                    <Link href={`/campaigns/?technique_id=${tech.technique_id}`} className={cls}>
                      {body}
                    </Link>
                  ) : (
                    <div className={cls}>{body}</div>
                  )}
                </TooltipTrigger>
                <TooltipContent className="max-w-xs whitespace-pre-line">
                  <p className="font-mono text-xs">{tech.technique_id}</p>
                  <p>{tech.name}</p>
                  <p className="text-muted-foreground">{tip.split('\n')[1]}</p>
                </TooltipContent>
              </Tooltip>
            )
          })}
        </div>
      ))}
    </div>
  )
}

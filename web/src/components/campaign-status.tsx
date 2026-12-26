'use client'
import { Badge } from '@/components/ui/badge'
import { useT } from './providers'
import type { CampaignStatus, Verdict } from '@/lib/types'
import type { Step } from '@/lib/reducers'
import type { Tone } from '@/lib/tones'

const VERDICT_TONE: Record<Verdict, Tone> = { detected: 'success', partial: 'warning', miss: 'destructive', inconclusive: 'muted' }
const STATUS_TONE: Record<CampaignStatus, Tone> = { planned: 'muted', running: 'info', completed: 'success', aborted: 'warning', error: 'destructive' }

export function VerdictBadge({ verdict }: { verdict: Verdict | null | undefined }) {
  const t = useT()
  return verdict ? <Badge variant={VERDICT_TONE[verdict]}>{t(`verdict.${verdict}`)}</Badge> : <span className="text-muted-foreground">—</span>
}

export function StatusBadge({ status }: { status: CampaignStatus }) {
  const t = useT()
  return <Badge variant={STATUS_TONE[status]}>{t(`status.${status}`)}</Badge>
}

const DOT: Record<Step['state'], string> = {
  done: 'bg-emerald-500 border-emerald-500', active: 'bg-primary border-primary animate-pulse',
  pending: 'border-muted-foreground/50', failed: 'bg-destructive border-destructive', skipped: 'border-border opacity-50',
}

export function Timeline({ steps }: { steps: Step[] }) {
  const t = useT()
  return (
    <ol className="flex flex-wrap items-center gap-2" aria-label="progress">
      {steps.map((s, i) => (
        <li key={s.key} className="flex items-center gap-2">
          <span className={`h-3 w-3 rounded-full border-2 ${DOT[s.state]}`} aria-hidden />
          <span className={`text-xs ${s.state === 'pending' || s.state === 'skipped' ? 'text-muted-foreground' : 'text-foreground'}`}>
            {t(`step.${s.key}`)}<span className="sr-only"> ({s.state})</span>
          </span>
          {i < steps.length - 1 && <span className="h-px w-6 bg-border" aria-hidden />}
        </li>
      ))}
    </ol>
  )
}

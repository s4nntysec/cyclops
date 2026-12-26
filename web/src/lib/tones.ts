import type { BadgeProps } from '@/components/ui/badge'

export type Tone = NonNullable<BadgeProps['variant']>

export const SIGMA_TONE: Record<string, Tone> = {
  draft: 'muted', pending_review: 'warning', approved: 'info', promoted: 'success', rejected: 'destructive',
}

export const MISSION_TONE: Record<string, Tone> = {
  running: 'info', completed: 'success', exhausted: 'warning', aborted: 'muted', error: 'destructive',
}

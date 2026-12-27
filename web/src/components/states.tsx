'use client'

import { Inbox } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { useT } from '@/components/providers'

export function LoadingState() {
  const t = useT()
  const label = t('common.loading')
  return (
    <div className="space-y-5" role="status" aria-label={label}>
      <Skeleton className="h-9 w-48" />
      <div className="space-y-4 rounded-lg border border-border/80 bg-card p-5">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-24 w-full" />
      </div>
      <span className="sr-only">{label}</span>
    </div>
  )
}

export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="flex min-h-[160px] flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border/80 p-6 text-center">
      <Inbox className="h-6 w-6 text-muted-foreground" aria-hidden />
      <p className="text-sm font-medium">{title}</p>
      {hint && <p className="max-w-sm text-sm text-muted-foreground">{hint}</p>}
    </div>
  )
}

'use client'

import { Inbox } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { useT } from '@/components/providers'

export function LoadingState() {
  const t = useT()
  const label = t('common.loading')
  return (
    <div className="space-y-3" role="status" aria-label={label}>
      <Skeleton className="h-8 w-1/3" />
      <Skeleton className="h-32 w-full" />
      <span className="sr-only">{label}</span>
    </div>
  )
}

export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="flex min-h-[200px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed p-8 text-center">
      <Inbox className="h-8 w-8 text-muted-foreground" aria-hidden />
      <p className="text-sm font-medium">{title}</p>
      {hint && <p className="max-w-sm text-sm text-muted-foreground">{hint}</p>}
    </div>
  )
}

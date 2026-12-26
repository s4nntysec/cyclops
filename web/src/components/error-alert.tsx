'use client'

import { AlertCircle } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { useT } from '@/components/providers'

export function ErrorAlert({ error }: { error: unknown }) {
  const t = useT()
  if (!error) return null
  return (
    <Alert variant="destructive">
      <AlertCircle className="h-4 w-4" />
      <AlertDescription>{error instanceof Error ? error.message : t('common.somethingWrong')}</AlertDescription>
    </Alert>
  )
}

'use client'
import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { AttackMatrix } from '@/components/attack-matrix'
import { buildMatrix } from '@/lib/matrix'
import { Card, CardContent } from '@/components/ui/card'
import { PageHeader } from '@/components/page-header'
import { LoadingState } from '@/components/states'
import { ErrorAlert } from '@/components/error-alert'
import { useT } from '@/components/providers'

export default function Techniques() {
  const t = useT()
  const cat = useQuery({ queryKey: ['catalog'], queryFn: api.catalog.list })
  const camps = useQuery({ queryKey: ['campaigns', 'matrix'], queryFn: () => api.campaigns.list({ status: 'completed', limit: 200 }) })
  const cols = useMemo(() => buildMatrix(cat.data?.items ?? [], camps.data?.items ?? []), [cat.data, camps.data])
  if (cat.isLoading || camps.isLoading) return <LoadingState />
  return (
    <div className="space-y-4">
      <PageHeader title={t('nav.techniques')} />
      <ErrorAlert error={cat.error ?? camps.error} />
      <Card>
        <CardContent className="space-y-3 pt-6">
          <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
            {[['bg-success/60', t('tech.legendDetected')], ['bg-warning/60', t('tech.legendPartial')], ['bg-destructive/60', t('tech.legendMiss')], ['bg-muted', t('tech.legendUntested')]].map(([c, l]) => (
              <span key={l} className="flex items-center gap-1.5"><span className={`h-3 w-3 rounded ${c}`} />{l}</span>
            ))}
          </div>
          <AttackMatrix columns={cols} />
          <p className="text-xs text-muted-foreground">{t('tech.help')}</p>
        </CardContent>
      </Card>
    </div>
  )
}

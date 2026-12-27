'use client'

import { Badge } from '@/components/ui/badge'
import { useT } from '@/components/providers'
import { dt } from '@/lib/format'
import type { CampaignExecutionResult } from '@/lib/types'

export function CampaignExecutionResultDetails({ result }: { result?: CampaignExecutionResult | null }) {
  const t = useT()

  if (!result) return <p className="text-sm text-muted-foreground">{t('execution.notRecorded')}</p>

  const traces = result.traces ?? []
  return (
    <div className="space-y-3 text-sm">
      <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-1">
        <dt className="text-muted-foreground">{t('execution.status')}</dt>
        <dd><Badge variant="secondary">{result.openaev_status || result.state || '—'}</Badge></dd>
        <dt className="text-muted-foreground">{t('execution.started')}</dt>
        <dd>{dt(result.started_at)}</dd>
        <dt className="text-muted-foreground">{t('execution.finished')}</dt>
        <dd>{dt(result.completed_at)}</dd>
        {result.atomic_testing_id && (
          <>
            <dt className="text-muted-foreground">{t('execution.atomicTesting')}</dt>
            <dd className="break-all font-mono text-xs">{result.atomic_testing_id}</dd>
          </>
        )}
      </dl>

      {!!result.expectations?.length && (
        <div>
          <div className="mb-1 text-xs text-muted-foreground">{t('execution.expectations')}</div>
          <div className="flex flex-wrap gap-1.5">
            {result.expectations.map((expectation, index) => (
              <Badge key={`${expectation.type}-${index}`} variant="outline">
                {expectation.type}: {expectation.result}
              </Badge>
            ))}
          </div>
        </div>
      )}

      <div className="space-y-2">
        <div className="text-xs text-muted-foreground">{t('execution.traces')}</div>
        {!result.traces_available ? (
          <p className="text-muted-foreground">{t('execution.tracesUnavailable')}</p>
        ) : traces.length === 0 ? (
          <p className="text-muted-foreground">{t('execution.noTraces')}</p>
        ) : (
          <ol className="max-h-96 space-y-2 overflow-auto">
            {traces.map((trace, index) => (
              <li key={`${trace.time ?? ''}-${trace.action}-${index}`} className="rounded-md border p-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant="outline">{trace.action || t('execution.trace')}</Badge>
                  {trace.status && <Badge variant="secondary">{trace.status}</Badge>}
                  {trace.time && <span className="text-xs text-muted-foreground">{dt(trace.time)}</span>}
                </div>
                {trace.message && (
                  <pre className="mt-2 whitespace-pre-wrap break-words font-sans text-xs">{trace.message}</pre>
                )}
                {trace.message_truncated && (
                  <p className="mt-1 text-xs text-muted-foreground">{t('execution.messageTruncated')}</p>
                )}
                {trace.structured_output && (
                  <details className="mt-2">
                    <summary className="cursor-pointer text-xs text-muted-foreground">{t('execution.structuredOutput')}</summary>
                    <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded bg-muted p-2 text-xs">
                      {JSON.stringify(trace.structured_output, null, 2)}
                    </pre>
                  </details>
                )}
                {trace.structured_output_truncated && (
                  <p className="mt-1 text-xs text-muted-foreground">{t('execution.outputTruncated')}</p>
                )}
              </li>
            ))}
          </ol>
        )}
        {result.traces_truncated && <p className="text-xs text-muted-foreground">{t('execution.tracesTruncated')}</p>}
      </div>
    </div>
  )
}

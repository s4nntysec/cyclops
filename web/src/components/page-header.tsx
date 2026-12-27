export function PageHeader({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border/70 pb-4">
      <h1 className="min-w-0 break-words text-2xl font-semibold leading-tight tracking-tight">{title}</h1>
      {children && <div className="flex shrink-0 flex-wrap items-center gap-2">{children}</div>}
    </div>
  )
}

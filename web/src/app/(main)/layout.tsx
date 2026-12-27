'use client'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import {
  Activity, Bot, ChevronsUpDown, CircleUserRound, ClipboardCheck, FileCode2, FlaskConical, Grid3x3,
  LayoutDashboard, LogOut, Menu, Radar, RefreshCw, ScrollText, Settings, ShieldAlert,
} from 'lucide-react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { SoowLogo } from '@/components/logo'
import { api, APIError } from '@/lib/api'
import { cn } from '@/lib/utils'
import { UserCtx } from '@/lib/user'
import type { User } from '@/lib/types'
import { useLang, useT } from '@/components/providers'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup,
  DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger,
} from '@/components/ui/sheet'
import { Separator } from '@/components/ui/separator'
import { Skeleton } from '@/components/ui/skeleton'

const NAV = [
  ['dashboard', '/dashboard/', LayoutDashboard], ['campaigns', '/campaigns/', Activity], ['missions', '/missions/', Bot],
  ['injects', '/injects/', FlaskConical], ['techniques', '/techniques/', Grid3x3], ['coverage', '/coverage/', Radar],
  ['retests', '/retests/', RefreshCw], ['gaps', '/gaps/', ShieldAlert], ['sigma', '/sigma/', FileCode2],
  ['approvals', '/approvals/', ClipboardCheck], ['audit', '/audit/', ScrollText], ['settings', '/settings/', Settings],
] as const

function Brand() {
  return (
    <div className="flex items-center gap-2.5">
      <SoowLogo className="h-6 w-auto shrink-0" />
      <span className="h-5 w-px bg-border" aria-hidden />
      <span className="text-sm font-semibold tracking-tight">CyclOps</span>
    </div>
  )
}

function SidebarBody({ user, count, path, onNavigate }: {
  user: User; count: number; path: string; onNavigate?: () => void
}) {
  const t = useT()
  const { lang, setLang } = useLang()
  const router = useRouter()
  const qc = useQueryClient()
  async function logout() {
    try { await api.auth.logout() } catch { /* the cookie is cleared server-side; leave regardless */ }
    qc.clear()
    router.replace('/login/')
  }
  return (
    <div className="flex h-full flex-col gap-4 p-4">
      <div className="flex h-10 items-center px-2">
        <Brand />
      </div>
      <nav className="flex-1 space-y-1 overflow-y-auto pr-1" aria-label="main">
        {NAV.filter(([k]) => k !== 'settings' || user.role === 'admin').map(([k, href, Icon]) => {
          const active = path.startsWith(href.slice(0, -1))
          return (
            <Button
              key={k}
              asChild
              variant={active ? 'secondary' : 'ghost'}
              className={cn(
                'h-10 w-full justify-start gap-2.5 border-l-2 border-transparent px-3 font-normal text-sidebar-foreground/75 transition-colors hover:text-sidebar-foreground',
                active && 'border-primary bg-primary/15 text-primary hover:bg-primary/20 hover:text-primary',
              )}
            >
              <Link href={href} onClick={onNavigate} aria-current={active ? 'page' : undefined}>
                <Icon className="h-4 w-4" aria-hidden />
                <span className="flex-1 text-left">{t(`nav.${k}`)}</span>
                {k === 'approvals' && count > 0 && (
                  <Badge variant="secondary" className="ml-auto px-1.5 py-0 text-[10px]" aria-label={t('nav.pending', { n: count })}>
                    {count}
                  </Badge>
                )}
              </Link>
            </Button>
          )
        })}
      </nav>
      <Separator />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" className="h-auto w-full justify-start gap-2 px-2 py-2">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-muted">
              <CircleUserRound className="h-4 w-4" />
            </span>
            <span className="flex min-w-0 flex-1 flex-col items-start gap-1">
              <span className="truncate text-sm font-medium leading-none">{user.username}</span>
              <span className="text-xs capitalize leading-none text-muted-foreground">{user.role}</span>
            </span>
            <ChevronsUpDown className="h-4 w-4 text-muted-foreground" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" side="top" className="w-56">
          <DropdownMenuLabel className="font-normal">
            <div className="flex flex-col gap-1">
              <p className="text-sm font-medium leading-none">{user.username}</p>
              <p className="text-xs capitalize leading-none text-muted-foreground">{user.role}</p>
            </div>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">{t('nav.language')}</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={lang} onValueChange={(v) => setLang(v as 'en' | 'pt-BR')}>
            <DropdownMenuRadioItem value="en">English</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="pt-BR">Português</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={logout} className="text-red-400 focus:text-red-400">
            <LogOut className="h-4 w-4" />
            {t('auth.logout')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

export default function MainLayout({ children }: { children: React.ReactNode }) {
  const t = useT()
  const router = useRouter()
  const path = usePathname()
  const [open, setOpen] = useState(false)
  const me = useQuery({ queryKey: ['me'], queryFn: api.auth.me, retry: false, staleTime: 60_000 })
  const pending = useQuery({ queryKey: ['approvals'], queryFn: api.approvals.pending, enabled: !!me.data, refetchInterval: 30_000 })

  useEffect(() => {
    if (me.error instanceof APIError && me.error.status === 401) router.replace('/login/')
  }, [me.error, router])

  useEffect(() => { setOpen(false) }, [path])

  if (me.isLoading || !me.data) {
    return (
      <main className="p-8">
        <div className="space-y-3" role="status" aria-label={t('common.loading')}>
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-40 w-full" />
        </div>
      </main>
    )
  }
  const user = me.data
  const count = pending.data?.items.length ?? 0

  return (
    <UserCtx.Provider value={user}>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground">
        {t('nav.skip')}
      </a>
      <div className="flex min-h-screen bg-muted/30">
        <aside className="sticky top-0 hidden h-screen w-60 shrink-0 border-r border-sidebar-border/70 bg-sidebar text-sidebar-foreground md:block">
          <SidebarBody user={user} count={count} path={path} />
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b bg-background px-4 md:hidden">
            <Sheet open={open} onOpenChange={setOpen}>
              <SheetTrigger asChild>
                <Button variant="ghost" size="icon" aria-label={t('nav.openMenu')}>
                  <Menu className="h-5 w-5" />
                </Button>
              </SheetTrigger>
              <SheetContent side="left" className="w-64 max-w-[85vw] bg-sidebar p-0 text-sidebar-foreground">
                <SheetTitle className="sr-only">CyclOps</SheetTitle>
                <SheetDescription className="sr-only">{t('auth.tagline')}</SheetDescription>
                <SidebarBody user={user} count={count} path={path} onNavigate={() => setOpen(false)} />
              </SheetContent>
            </Sheet>
            <Brand />
            {count > 0 && (
              <Badge variant="secondary" className="ml-auto" aria-label={t('nav.pending', { n: count })}>{count}</Badge>
            )}
          </header>
          <main id="main" tabIndex={-1} className="min-w-0 flex-1 p-4 outline-none sm:p-6 xl:p-8">
            <div className="mx-auto w-full max-w-[1680px]">
              {children}
            </div>
          </main>
        </div>
      </div>
    </UserCtx.Provider>
  )
}

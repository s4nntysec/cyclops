'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2 } from 'lucide-react'
import { api } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ErrorAlert } from '@/components/error-alert'
import { SoowLogo } from '@/components/logo'
import { useT } from '@/components/providers'

export default function LoginPage() {
  const t = useT()
  const router = useRouter()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setError(null)
    try {
      await api.auth.login(username, password) // the server sets the HttpOnly session cookie
      setPassword('')
      router.replace('/dashboard/')
    } catch (err) { setError(err) } finally { setBusy(false) }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-6 sm:p-10">
      <div className="w-full max-w-sm space-y-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <SoowLogo className="h-9 w-auto" />
          <p className="text-2xl font-semibold tracking-tight">CyclOps</p>
        </div>

        <Card className="border-border/80 bg-card/90 shadow-xl shadow-black/20">
          <CardHeader>
            <CardTitle className="text-xl">{t('auth.login')}</CardTitle>
            <CardDescription>{t('auth.tagline')}</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={submit} className="grid gap-4">
              <div className="grid gap-2">
                <Label htmlFor="u">{t('auth.username')}</Label>
                <Input id="u" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} required maxLength={128} />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="p">{t('auth.password')}</Label>
                <Input id="p" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required maxLength={72} />
              </div>
              <ErrorAlert error={error} />
              <Button type="submit" disabled={busy} className="w-full">
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}{t('auth.login')}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </main>
  )
}

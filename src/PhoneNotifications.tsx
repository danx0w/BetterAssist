// Phone notifications: the Pi checks TeachAssist for you and buzzes this phone when a mark is posted or changes.
import { useEffect, useRef, useState, type ReactNode } from 'react'

type Kind = 'marks' | 'average'
type Saved = { kinds: Kind[]; ignore: string[]; status: 'ok' | 'login'; checked: number | null } | null

const KINDS: [Kind, string, string][] = [
  ['marks', 'New marks', 'A teacher posts a mark, with what you got and your new course mark.'],
  ['average', 'Course mark changes', 'Your course mark changes without a new mark, like an edited mark or a final being posted.'],
]
/** This app's https address (set VITE_APP_URL in .env.local), shown when it's opened over plain http. */
const ADDRESS: string | undefined = import.meta.env.VITE_APP_URL

const supported = () => window.isSecureContext && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
const standalone = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
const iPhone = /iPhone|iPad|iPod/.test(navigator.userAgent)

/** The notification worker, registered if needed; fails instead of waiting forever where a browser can't run one. */
async function worker() {
  await navigator.serviceWorker.register('/sw.js')
  let timer = 0
  try {
    return await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<never>((_, reject) => {
        timer = window.setTimeout(() => reject(Error("This browser can't receive notifications.")), 10_000)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

const keyBytes = (key: string) => Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))

async function post(action: string, body: object) {
  const response = await fetch('/api/push/' + action, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw Error(data.error ?? 'Notifications are unavailable right now.')
  return data
}

export function PhoneNotifications({ getLogin, hidden }: {
  /** The TeachAssist login in memory (the Pi needs it to check for new marks). */
  getLogin: () => { username: string; password: string } | null
  /** Courses you hid: no notifications for them. */
  hidden: string[]
}) {
  const [endpoint, setEndpoint] = useState<string>()
  const [saved, setSaved] = useState<Saved>()
  const [picked, setPicked] = useState<Kind[]>(KINDS.map(([k]) => k))
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [broken, setBroken] = useState(false)
  const ok = supported()

  useEffect(() => { // This phone's current subscription, if any.
    if (!ok) return
    worker()
      .then((registration) => registration.pushManager.getSubscription())
      .then(async (subscription) => {
        if (!subscription) return setSaved(null)
        setEndpoint(subscription.endpoint)
        const data = await fetch('/api/push/status?' + new URLSearchParams({ endpoint: subscription.endpoint })).then((r) => r.json())
        setSaved(data.subscription ?? null)
        if (data.subscription) setPicked(data.subscription.kinds)
      })
      .catch(() => {
        setSaved(null)
        setBroken(true)
      })
  }, [ok])

  // Keep the Pi's list of hidden courses in step with yours.
  const hiddenKey = hidden.join('|')
  const sentKey = useRef<string | null>(null)
  useEffect(() => {
    if (!saved || !endpoint) return
    if (sentKey.current == null) sentKey.current = saved.ignore.join('|')
    if (sentKey.current === hiddenKey) return
    sentKey.current = hiddenKey
    void post('settings', { endpoint, kinds: saved.kinds, ignore: hidden }).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hiddenKey, saved, endpoint])

  async function run(task: () => Promise<string>) {
    setBusy(true)
    setMessage('')
    try {
      setMessage(await task())
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Something went wrong.')
    }
    setBusy(false)
  }

  // Only ever called from a button tap (iPhone asks for permission only then).
  const turnOn = () => run(async () => {
    const login = getLogin()
    if (!login) throw Error('Sign in to TeachAssist first.')
    if ((await Notification.requestPermission()) !== 'granted') {
      throw Error('Notifications are blocked. Allow them in Settings → Notifications → BetterAssist.')
    }
    const registration = await worker()
    const { key } = await fetch('/api/push/key').then((r) => r.json())
    const subscription = (await registration.pushManager.getSubscription())
      ?? (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) }))
    const data = await post('subscribe', { subscription: subscription.toJSON(), ...login, kinds: picked, ignore: hidden })
    setEndpoint(subscription.endpoint)
    sentKey.current = hidden.join('|')
    setSaved(data.subscription)
    return "Notifications are on. You'll hear about new marks within about half an hour."
  })

  const choose = (next: Kind[]) => {
    setPicked(next)
    if (saved && endpoint) {
      void run(async () => {
        const data = await post('settings', { endpoint, kinds: next, ignore: hidden })
        setSaved(data.subscription)
        return 'Saved.'
      })
    }
  }

  const turnOff = () => run(async () => {
    const subscription = await (await worker()).pushManager.getSubscription()
    if (subscription) {
      await post('unsubscribe', { endpoint: subscription.endpoint })
      await subscription.unsubscribe()
    }
    setSaved(null)
    setEndpoint(undefined)
    return 'Notifications are off, and your login was erased from the Pi.'
  })

  const test = () => run(async () => {
    await post('test', { endpoint })
    return 'Test sent. It should arrive in a few seconds.'
  })

  let blocked: ReactNode = null
  if (!window.isSecureContext) {
    blocked = <>Notifications need the secure address. Open {ADDRESS ? <strong>{ADDRESS}</strong> : 'its https address'}
      {iPhone ? ', tap Share → Add to Home Screen, then open BetterAssist from your home screen.' : '.'}</>
  } else if (iPhone && !standalone()) {
    blocked = <>On iPhone, notifications only work from the home-screen app: tap Share → <strong>Add to Home Screen</strong>, then
      open BetterAssist from there.</>
  } else if (!ok || broken) {
    blocked = "This browser can't receive notifications."
  }

  return (
    <>
      <h3 className="section-label">Phone notifications</h3>
      <div className="phone-notify">
        {blocked ? <p className="settings-note">{blocked}</p>
          : saved === undefined ? <p className="settings-note">Checking this device…</p>
          : <>
            {KINDS.map(([key, label, note]) => (
              <label key={key} className="switch-row">
                <span><strong>{label}</strong><small>{note}</small></span>
                <input type="checkbox" role="switch" checked={picked.includes(key)} disabled={busy}
                  onChange={(e) => choose(e.target.checked ? [...picked, key] : picked.filter((k) => k !== key))} />
              </label>
            ))}
            {saved?.status === 'login' && (
              <p className="settings-note warn">TeachAssist didn't accept the saved login (did your password change?). Tap Turn on again to update it.</p>
            )}
            <div className="phone-actions">
              {saved && saved.status === 'ok' ? <>
                <button className="pill" disabled={busy || !endpoint} onClick={test}>Send test</button>
                <button className="pill ghost danger" disabled={busy} onClick={turnOff}>Turn off</button>
              </> : <>
                <button className="pill" disabled={busy || !picked.length} onClick={turnOn}>
                  {busy ? 'Turning on…' : 'Turn on'}
                </button>
                {saved && <button className="pill ghost danger" disabled={busy} onClick={turnOff}>Turn off</button>}
              </>}
            </div>
          </>}
        {message && <p role="status" className="settings-note">{message}</p>}
        <p className="settings-note">
          To notify you, your Raspberry Pi keeps your TeachAssist login, encrypted, and checks your marks about every
          30 minutes. Turn off erases it. Signing out of better assist doesn't turn notifications off.
        </p>
      </div>
    </>
  )
}

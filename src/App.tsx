import { useEffect, useRef, useState } from 'react'
import { PhoneNotifications } from './PhoneNotifications.tsx'
import { CourseDetail, CourseList, SemesterEditor, SignInSheet } from './Marks.tsx'
import { average, currentSemester, fetchReport, formatMark, mergeSaved, ReportError, schoolYears, currentSchoolYear, semesters, type Course, type Report } from './teachassist.ts'
import { useTheme, type ThemeMode } from './theme.ts'
import { clearSession, deleteHistory, loadHistory, loadSession, saveHistory, saveSession } from './session.ts'
import { addNotices, diffReports, timeAgo, type Notice } from './notifications.ts'
import { PrefsContext, usePrefs, usePrefsState, type MarkStyle, type Prefs } from './prefs.ts'

type Tab = 'home' | 'tasks' | 'notes' | 'settings'

const NAV: { id: Tab; label: string }[] = [
  { id: 'home', label: 'Home' },
  { id: 'tasks', label: 'Tasks' },
  { id: 'notes', label: 'Notes' },
  { id: 'settings', label: 'Settings' },
]

const FEATURES = [
  { title: 'Track Progress', src: '/art/feature-progress.svg' },
  { title: 'Smart Help', src: '/art/feature-help.svg' },
  { title: 'On the Go', src: '/art/feature-mobile.svg' },
]

const ICONS = {
  sun: 'M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8zM12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4L6 18M18 6l1.4-1.4',
  moon: 'M20.5 13.4A8.5 8.5 0 1 1 10.6 3.5a6.6 6.6 0 0 0 9.9 9.9z',
  user: 'M19.5 20.5a7.5 7.5 0 0 0-15 0M12 3.5a4 4 0 1 0 0 8a4 4 0 1 0 0-8z',
  system: 'M3.5 5.5h17v11h-17zM9 20.5h6M12 16.5v4',
  bell: 'M6 9.5a6 6 0 1 1 12 0c0 4.6 1.8 6.3 2.3 6.8H3.7C4.2 15.8 6 14.1 6 9.5zM10 19.5a2 2 0 0 0 4 0',
}

function NavIcon({ id }: { id: string }) {
  return <img className="nav-icon" src={`/art/icon-${id}.svg`} alt="" width="24" height="24" />
}

function Icon({ d, size = 22 }: { d: string; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  )
}

function Wordmark() {
  return (
    <span className="wordmark">
      <img src="/art/app-icon.png" alt="" />
      better assist
    </span>
  )
}

function greeting() {
  const h = new Date().getHours()
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
}

const today = () => new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })

/* ----------------------------------------------------------------- top bar */

function TopBar({ active, onNavigate, resolved, onToggleTheme, report, onAccount, notices, onOpenNotice, onReadAll, onClearNotices }: {
  notices: Notice[]
  onOpenNotice: (n: Notice) => void
  onReadAll: () => void
  onClearNotices: () => void
  active: Tab
  onNavigate: (tab: Tab) => void
  resolved: 'light' | 'dark'
  onToggleTheme: () => void
  report: Report | null
  onAccount: () => void
}) {
  const { showAverage, semesterOf, hiddenCourses } = usePrefs()
  // The top bar shows the average for the semester happening now.
  const thisYear = report ? currentSchoolYear(schoolYears(report.courses))?.courses ?? report.courses : []
  const avg = report ? average((currentSemester(semesters(thisYear, semesterOf))?.courses ?? thisYear).filter((c) => !hiddenCourses.includes(c.code))) : null
  return (
    <header className="topbar">
      <button className="topbar-brand" onClick={() => onNavigate('home')} aria-label="better assist home">
        <Wordmark />
      </button>
      <nav className="topnav" aria-label="Main">
        {NAV.map((n) => (
          <button key={n.id} className={active === n.id ? 'topnav-item active' : 'topnav-item'}
            aria-current={active === n.id ? 'page' : undefined} onClick={() => onNavigate(n.id)}>
            <NavIcon id={n.id} />
            {n.label}
          </button>
        ))}
      </nav>
      <div className="topbar-actions">
        {report && <Bell notices={notices} onOpen={onOpenNotice} onReadAll={onReadAll} onClear={onClearNotices} />}
        <button className="icon-btn" onClick={onToggleTheme}
          aria-label={resolved === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          title={resolved === 'dark' ? 'Light mode' : 'Dark mode'}>
          <Icon d={resolved === 'dark' ? ICONS.sun : ICONS.moon} />
        </button>
        {report ? (
          <button className="status-pill" onClick={onAccount} title="TeachAssist connected">
            <span className="dot" aria-hidden="true" />
            <span className={showAverage ? 'status-label' : 'status-label always'}>TeachAssist</span>
            {showAverage && <b>{formatMark(avg)}</b>}
          </button>
        ) : (
          <button className="status-pill connect-pill" onClick={onAccount}>Connect</button>
        )}
        <button className="avatar" onClick={onAccount} aria-label="Account and settings">
          <Icon d={ICONS.user} size={20} />
        </button>
      </div>
    </header>
  )
}

/* -------------------------------------------------------------------- bell */

function Bell({ notices, onOpen, onReadAll, onClear }: {
  notices: Notice[]
  onOpen: (n: Notice) => void
  onReadAll: () => void
  onClear: () => void
}) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const unread = notices.filter((n) => !n.read).length

  // Close on a click outside or Escape; everything counts as read once the panel closes.
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false)
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
      onReadAll()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  return (
    <div className="bell" ref={box}>
      <button className={open ? 'icon-btn active' : 'icon-btn'} onClick={() => setOpen((o) => !o)}
        aria-label={unread ? `Notifications, ${unread} new` : 'Notifications'} aria-expanded={open} aria-haspopup="dialog">
        <Icon d={ICONS.bell} />
        {unread > 0 && <span className="bell-badge" aria-hidden="true">{unread > 9 ? '9+' : unread}</span>}
      </button>
      {open && (
        <div className="bell-panel" role="dialog" aria-label="Notifications">
          <div className="bell-head">
            <strong>Notifications</strong>
            {notices.length > 0 && <button className="link-btn inline" onClick={onClear}>Clear all</button>}
          </div>
          {notices.length === 0 ? (
            <p className="bell-empty">
              No new marks yet. When a teacher posts a mark, it shows up here the next time your marks refresh.
            </p>
          ) : (
            <ul className="bell-list">
              {notices.map((n) => (
                <li key={n.id}>
                  <button className={n.read ? 'bell-item' : 'bell-item unread'} onClick={() => {
                    setOpen(false)
                    onOpen(n)
                  }}>
                    <span className="bell-dot" aria-hidden="true" />
                    <span className="bell-text">
                      <span className="bell-course">{n.courseName}<small>{timeAgo(n.at)}</small></span>
                      <strong>{n.title}</strong>
                      <span className="bell-detail">
                        {n.detail}
                        {n.change != null && (
                          <b className={n.change > 0 ? 'up' : 'down'}> ({n.change > 0 ? '+' : '−'}{Math.abs(n.change).toFixed(1)})</b>
                        )}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}

/* ---------------------------------------------------------------- settings */

const THEME_OPTIONS: { id: ThemeMode; label: string; icon: string }[] = [
  { id: 'light', label: 'Light', icon: ICONS.sun },
  { id: 'dark', label: 'Dark', icon: ICONS.moon },
  { id: 'system', label: 'System', icon: ICONS.system },
]

function Switch({ label, note, checked, onChange }: {
  label: string
  note: string
  checked: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <label className="switch-row">
      <span>
        <strong>{label}</strong>
        <small>{note}</small>
      </span>
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  )
}

const MARK_STYLES: { id: MarkStyle; label: string }[] = [
  { id: 'ring', label: 'Ring' },
  { id: 'bar', label: 'Bar' },
  { id: 'number', label: 'Number' },
]

function Settings({ mode, setMode, prefs, updatePrefs, report, onConnect, onSignOut, onDeleteHistory, getLogin }: {
  onDeleteHistory: () => void
  getLogin: () => { username: string; password: string } | null
  mode: ThemeMode
  setMode: (m: ThemeMode) => void
  prefs: Prefs
  updatePrefs: (p: Partial<Prefs>) => void
  report: Report | null
  onConnect: () => void
  onSignOut: () => void
}) {
  return (
    <section className="settings">
      <h3 className="section-label">Appearance</h3>
      <div className="theme-picker" role="radiogroup" aria-label="Theme">
        {THEME_OPTIONS.map((o) => (
          <button key={o.id} role="radio" aria-checked={mode === o.id}
            className={`theme-option theme-${o.id}${mode === o.id ? ' selected' : ''}`} onClick={() => setMode(o.id)}>
            <span className="theme-preview" aria-hidden="true">
              <i /><i /><i />
            </span>
            <span className="theme-label"><Icon d={o.icon} size={16} /> {o.label}</span>
          </button>
        ))}
      </div>
      <p className="settings-note">System follows your device's light or dark setting.</p>

      <h3 className="section-label">Marks</h3>
      <div className="style-picker" role="radiogroup" aria-label="Show marks as">
        {MARK_STYLES.map((o) => (
          <button key={o.id} role="radio" aria-checked={prefs.markStyle === o.id}
            className={`style-option${prefs.markStyle === o.id ? ' selected' : ''}`}
            onClick={() => updatePrefs({ markStyle: o.id })}>
            <span className={`style-sample sample-${o.id}`} aria-hidden="true"><b>87.4</b><i /></span>
            {o.label}
          </button>
        ))}
      </div>
      <Switch label="Hide courses with no mark" checked={prefs.hideUnmarked}
        note={'Courses with no mark yet, like "Please see teacher".'}
        onChange={(v) => updatePrefs({ hideUnmarked: v })} />
      <Switch label="Show spares" checked={prefs.showSpares}
        note="Spare periods in your course list."
        onChange={(v) => updatePrefs({ showSpares: v })} />
      <Switch label="Show average" checked={prefs.showAverage}
        note="Your semester average on the marks page and in the top bar."
        onChange={(v) => updatePrefs({ showAverage: v })} />

      <h3 className="section-label">TeachAssist</h3>
      <div className="settings-card">
        <img src="/art/app-icon.png" alt="" />
        <div>
          <strong>{report ? 'Connected' : 'Not connected'}</strong>
          <span>
            {report
              ? `${report.courses.length} ${report.courses.length === 1 ? 'course' : 'courses'} · updated ${new Date(report.fetchedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
              : 'Sign in to see your marks and assignments.'}
          </span>
        </div>
        {report
          ? <button className="pill ghost" onClick={onSignOut}>Sign out</button>
          : <button className="pill" onClick={onConnect}>Connect</button>}
      </div>

      {report && (
        <>
          <h3 className="section-label">Saved data</h3>
          <div className="settings-card saved-card">
            <div>
              <strong>Marks history</strong>
              <span>
                {(() => {
                  const years = schoolYears(report.courses).filter((y) => y.grade)
                  const kept = report.courses.filter((c) => c.archived).length
                  return `${report.courses.length} ${report.courses.length === 1 ? 'course' : 'courses'}${years.length ? ` · ${years.map((y) => y.label).join(', ')}` : ''}` +
                    (kept ? ` · ${kept} no longer on TeachAssist` : '')
                })()}
              </span>
              <small>
                Every course TeachAssist shows you is kept on this device, encrypted, so past grades stay after
                TeachAssist stops listing them. It stays when you sign out.
              </small>
            </div>
            <button className="pill ghost danger" onClick={onDeleteHistory}>Delete</button>
          </div>
        </>
      )}

      {report && <PhoneNotifications getLogin={getLogin} hidden={prefs.hiddenCourses} />}

      <h3 className="section-label">About</h3>
      <p className="settings-note">
        better assist isn't affiliated with YRDSB or TeachAssist. Your TeachAssist password is only sent to
        TeachAssist to sign you in. If you chose to stay signed in, it's kept encrypted on this device only;
        Sign out erases it. Your marks history is kept on this device, encrypted, until you delete it above.
      </p>
    </section>
  )
}

function ComingSoon({ title }: { title: string }) {
  return (
    <section className="coming-soon">
      <img src={`/art/icon-${title.toLowerCase()}.svg`} alt="" />
      <h2>{title} are coming soon</h2>
      <p>This part of better assist isn't built yet.</p>
    </section>
  )
}

/* --------------------------------------------------------------------- app */

export default function App() {
  const [active, setActive] = useState<Tab>('home')
  const { mode, setMode, resolved } = useTheme()
  const { prefs, update: updatePrefs } = usePrefsState()

  // TeachAssist: the login lives in memory, and (with "Keep me signed in") encrypted on this device.
  const [report, setReport] = useState<Report | null>(null)
  const [openCourse, setOpenCourse] = useState<Course | null>(null)
  const [showSignIn, setShowSignIn] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [semesterKey, setSemesterKey] = useState<string | null>(null)
  const [yearKey, setYearKey] = useState<string | null>(null)
  const [editSemesters, setEditSemesters] = useState(false)
  const login = useRef<{ username: string; password: string; remember: boolean } | null>(null)
  const [notices, setNotices] = useState<Notice[]>([])
  // Latest values for async code (refresh runs after awaits, and on restore before state settles).
  const reportRef = useRef<Report | null>(null)
  const hiddenRef = useRef<string[]>([])
  useEffect(() => {
    reportRef.current = report
    hiddenRef.current = prefs.hiddenCourses
  }, [report, prefs.hiddenCourses])

  /** Add the courses saved on this device (past years) to a fresh report, and save the result. */
  async function withHistory(username: string, fresh: Report): Promise<Report> {
    const courses = mergeSaved(await loadHistory(username), fresh.courses)
    void saveHistory(username, courses)
    return { ...fresh, courses }
  }

  async function refresh() {
    const current = login.current
    if (!current) return
    setRefreshing(true)
    try {
      const fresh = await withHistory(current.username, await fetchReport(current.username, current.password))
      if (login.current !== current) return // signed out meanwhile
      // Bell: anything marked since the marks we already had.
      const previous = reportRef.current
      if (previous) {
        const found = diffReports(previous, fresh, hiddenRef.current)
        if (found.length) setNotices((list) => addNotices(list, found))
      }
      reportRef.current = fresh
      setReport(fresh)
    } catch (err) {
      // Password changed on TeachAssist: forget the saved login and ask again.
      if (err instanceof ReportError && err.status === 401 && login.current === current) {
        signOut()
        setShowSignIn(true)
      }
      // Otherwise keep showing the last marks; the next refresh can try again.
    } finally {
      setRefreshing(false)
    }
  }

  // Signed in last time: show the saved marks straight away, then fetch fresh ones.
  useEffect(() => {
    let cancelled = false
    void loadSession().then((saved) => {
      if (cancelled || !saved || login.current) return
      login.current = { username: saved.username, password: saved.password, remember: true }
      if (saved.report) {
        reportRef.current = saved.report
        setReport(saved.report)
      }
      setNotices(saved.notices ?? [])
      void refresh()
    })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // "Keep me signed in": keep the saved copy (marks + bell) up to date.
  useEffect(() => {
    const current = login.current
    if (!current?.remember || !report) return
    void saveSession({ username: current.username, password: current.password, report, notices })
  }, [report, notices])

  // Check for new marks when you come back to the app (at most every 10 minutes).
  useEffect(() => {
    const onVisible = () => {
      const last = reportRef.current ? new Date(reportRef.current.fetchedAt).getTime() : 0
      if (document.visibilityState === 'visible' && login.current && Date.now() - last > 10 * 60_000) void refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function deleteSavedHistory() {
    const current = login.current
    if (!current) return
    const ok = window.confirm(
      'Delete your saved marks history from this device?\n\nCourses TeachAssist no longer lists will be gone for good. ' +
        'Your current courses will be saved again the next time your marks refresh.',
    )
    if (!ok) return
    await deleteHistory(current.username)
    setYearKey(null)
    setReport((r) => (r ? { ...r, courses: r.courses.filter((c) => !c.archived) } : r))
  }

  function signOut() {
    login.current = null
    setSemesterKey(null)
    setYearKey(null)
    void clearSession()
    reportRef.current = null
    setNotices([])
    setReport(null)
    setOpenCourse(null)
  }

  function go(tab: Tab) {
    setActive(tab)
    setOpenCourse(null)
    window.scrollTo({ top: 0 })
  }

  const heading: Partial<Record<Tab, [string, string]>> = {
    home: [greeting(), today()],
    settings: ['Settings', 'Appearance and account'],
  }
  const page = openCourse ? undefined : heading[active]

  return (
    <PrefsContext.Provider value={prefs}>
    <div className="shell">
      <div className="column">
        <TopBar active={active} onNavigate={go} resolved={resolved}
          onToggleTheme={() => setMode(resolved === 'dark' ? 'light' : 'dark')}
          report={report}
          onAccount={() => (report ? go('settings') : setShowSignIn(true))}
          notices={notices}
          onReadAll={() => setNotices((list) => (list.some((n) => !n.read) ? list.map((n) => ({ ...n, read: true })) : list))}
          onClearNotices={() => setNotices([])}
          onOpenNotice={(n) => {
            const course = report?.courses.find((c) => c.code === n.courseCode)
            go('home')
            if (course?.assignments?.length) setOpenCourse(course)
          }} />

        <main className="main">
          {page && (
            <div className="page-head">
              <h1>{page[0]}</h1>
              <p>{page[1]}</p>
            </div>
          )}
          {active === 'settings' && (
            <Settings mode={mode} setMode={setMode} prefs={prefs} updatePrefs={updatePrefs} report={report}
              onConnect={() => setShowSignIn(true)} onSignOut={signOut} onDeleteHistory={deleteSavedHistory}
              getLogin={() => login.current && { username: login.current.username, password: login.current.password }} />
          )}
          {active === 'tasks' && <ComingSoon title="Tasks" />}
          {active === 'notes' && <ComingSoon title="Notes" />}

          {active === 'home' && (openCourse ? (
            <CourseDetail course={openCourse} onBack={() => setOpenCourse(null)} />
          ) : (
            <>
              {!report && <section className="hero">
                <div className="hero-text">
                  <span className="hero-brand">better assist</span>
                  <h2>Your everyday assistant, made better.</h2>
                  <button className="cta" onClick={() => setShowSignIn(true)}>Get Started</button>
                </div>
                <img className="hero-art" src="/art/hero-art.svg" alt="" />
              </section>}

              {report ? (
                <CourseList report={report} onOpen={setOpenCourse} onRefresh={refresh}
                  onSignOut={signOut} refreshing={refreshing}
                  semesterKey={semesterKey} onSemester={setSemesterKey}
                  yearKey={yearKey} onYear={(k) => {
                    setYearKey(k)
                    setSemesterKey(null)
                  }} onSettings={() => go('settings')}
                  onEditSemesters={() => setEditSemesters(true)} />
              ) : (
                <>
                  <button className="connect" onClick={() => setShowSignIn(true)}>
                    <img src="/art/app-icon.png" alt="" />
                    <span>
                      <strong>Connect TeachAssist</strong>
                      <small>See all your marks, assignments and averages in one place.</small>
                    </span>
                    <span className="chev" aria-hidden="true">›</span>
                  </button>

                  <section className="features">
                    {FEATURES.map((f) => (
                      <article key={f.title} className="feature">
                        <img src={f.src} alt="" />
                        <h2>{f.title}</h2>
                      </article>
                    ))}
                  </section>
                </>
              )}

            </>
          ))}

        </main>
      </div>

      {editSemesters && report && (
        <SemesterEditor courses={(() => {
          const years = schoolYears(report.courses)
          return (years.find((y) => y.key === yearKey) ?? currentSchoolYear(years))?.courses ?? report.courses
        })()} overrides={prefs.semesterOf}
          onChange={(semesterOf) => updatePrefs({ semesterOf })}
          hidden={prefs.hiddenCourses} onHiddenChange={(hiddenCourses) => updatePrefs({ hiddenCourses })}
          onClose={() => setEditSemesters(false)} />
      )}

      {showSignIn && (
        <SignInSheet
          signIn={async (username, password) => withHistory(username, await fetchReport(username, password))}
          onClose={() => setShowSignIn(false)}
          onSignedIn={(r, username, password, remember) => {
            login.current = { username, password, remember }
            if (!remember) void clearSession()
            reportRef.current = r
            setReport(r)
            setShowSignIn(false)
            go('home')
          }}
        />
      )}

      <nav className="tabbar">
        {NAV.map((n) => (
          <button key={n.id} className={active === n.id ? 'tab active' : 'tab'}
            onClick={() => go(n.id)}>
            <NavIcon id={n.id} />
            <span>{n.label}</span>
          </button>
        ))}
      </nav>
    </div>
    </PrefsContext.Provider>
  )
}

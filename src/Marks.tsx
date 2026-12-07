import { useEffect, useRef, useState, type FormEvent } from 'react'
import { usePrefs } from './prefs.ts'
import { MarkChart } from './MarkChart.tsx'
import { autoPlacement, average, currentSchoolYear, schoolYears, markHistory, calculatedMark, CATEGORY_NAMES, currentSemester, semesters, visibleCourses, categoryMark, categoryName, displayMark, formatMark, percent, ringMark, shortPercent, type Course, type Placement, type Report, type SemesterOverrides } from './teachassist.ts'

/* ------------------------------------------------------------ mark ring */

/** A mark drawn the way the user picked in Settings: ring, bar or just the number. */
export function MarkRing(props: { value: number | null; size?: number; stroke?: number }) {
  const { markStyle } = usePrefs()
  const { value, size = 64 } = props
  if (markStyle === 'ring') return <Ring {...props} />
  const pct = value == null ? 0 : Math.max(0, Math.min(100, value))
  return (
    <span className={`mark-badge mark-${markStyle}`} style={{ width: size, fontSize: size * 0.27 }} aria-hidden="true">
      <b>{value == null ? '—' : ringMark(value)}</b>
      {markStyle === 'bar' && <i><span style={{ width: `${pct}%` }} /></i>}
    </span>
  )
}

function Ring({ value, size = 64, stroke = 6 }: { value: number | null; size?: number; stroke?: number }) {
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const pct = value == null ? 0 : Math.max(0, Math.min(100, value))
  return (
    <svg className="ring" width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--green-100)" strokeWidth={stroke} />
      {pct > 0 && (
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="url(#ringGrad)" strokeWidth={stroke}
          strokeLinecap="round" strokeDasharray={`${(pct / 100) * c} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      )}
      <defs>
        <linearGradient id="ringGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--teal)" /><stop offset="1" stopColor="var(--emerald)" />
        </linearGradient>
      </defs>
      <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle" className="ring-text"
        fontSize={size * (value == null ? 0.3 : 0.22)}>
        {value == null ? '—' : ringMark(value)}
      </text>
    </svg>
  )
}

/* -------------------------------------------------------- sign-in sheet */

export function SignInSheet({ onClose, onSignedIn, signIn }: {
  onClose: () => void
  onSignedIn: (report: Report, username: string, password: string, remember: boolean) => void
  signIn: (username: string, password: string) => Promise<Report>
}) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [remember, setRemember] = useState(true)
  const first = useRef<HTMLInputElement>(null)

  useEffect(() => {
    first.current?.focus()
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, onClose])

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      const report = await signIn(username.trim(), password)
      onSignedIn(report, username.trim(), password, remember)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="sheet-backdrop" onClick={() => !busy && onClose()}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="signin-title" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grip" aria-hidden="true" />
        <img className="sheet-logo" src="/art/app-icon.png" alt="" />
        <h2 id="signin-title">Connect TeachAssist</h2>
        <p className="sheet-sub">Sign in with your YRDSB TeachAssist login to see your marks.</p>

        <form onSubmit={submit} className="signin-form">
          <label>
            Student number
            <input ref={first} value={username} onChange={(e) => setUsername(e.target.value)}
              inputMode="numeric" autoComplete="username" autoCapitalize="off" spellCheck={false}
              placeholder="340000000" required disabled={busy} />
          </label>
          <label>
            Password
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password" required disabled={busy} />
          </label>
          <label className="remember">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} disabled={busy} />
            Keep me signed in on this device
          </label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="cta wide" type="submit" disabled={busy || !username.trim() || !password}>
            {busy ? <><span className="spinner" aria-hidden="true" /> Loading your marks…</> : 'Sign in'}
          </button>
        </form>

        <p className="fine-print">
          Your password is only sent to TeachAssist to sign you in. If you stay signed in, it's kept
          encrypted on this device only, and Sign out erases it. Your marks are also saved here, encrypted, so past grades
          stay; delete them in Settings. better assist isn't affiliated with YRDSB or TeachAssist.
        </p>
        <button className="link-btn" onClick={onClose} disabled={busy}>Cancel</button>
      </div>
    </div>
  )
}

/* ---------------------------------------------------------- course list */

export function CourseList({ report, onOpen, onRefresh, onSignOut, refreshing, semesterKey, onSemester, onSettings, onEditSemesters, yearKey, onYear }: {
  yearKey: string | null
  onYear: (key: string) => void
  report: Report
  onOpen: (c: Course) => void
  onRefresh: () => void
  onSignOut: () => void
  refreshing: boolean
  semesterKey: string | null
  onSemester: (key: string) => void
  onSettings?: () => void
  onEditSemesters?: () => void
}) {
  const prefs = usePrefs()
  const { showAverage } = prefs
  // Group everything into semesters first, so the tabs don't change when filters hide courses.
  // Grade (school year) first, then the semester within it.
  const years = schoolYears(report.courses)
  const year = years.find((y) => y.key === yearKey) ?? currentSchoolYear(years)
  const terms = semesters(year?.courses ?? report.courses, prefs.semesterOf)
  const term = terms.find((t) => t.key === semesterKey) ?? currentSemester(terms)
  const all = term?.courses ?? report.courses
  const courses = visibleCourses(all, prefs)
  const hidden = all.length - courses.length
  const avg = average(courses)
  const updated = new Date(report.fetchedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

  return (
    <section className="marks">
      <div className="marks-head">
        <div className="avg">
          {showAverage && <MarkRing value={avg} size={84} stroke={8} />}
          <div>
            <h2>Your marks{years.length === 1 && year?.grade && <span className="grade-chip">{year.label}</span>}</h2>
            <p>
              {showAverage && `${term && terms.length > 1 ? `${term.label} average` : 'Average'} ${formatMark(avg)} · `}
              updated {updated}
            </p>
          </div>
        </div>
        <div className="marks-actions">
          <button className="pill" onClick={onRefresh} disabled={refreshing}>{refreshing ? 'Refreshing…' : 'Refresh'}</button>
          <button className="pill ghost" onClick={onSignOut}>Sign out</button>
        </div>
      </div>

      {years.length > 1 && (
        <div className="grade-tabs" role="tablist" aria-label="Grade">
          {years.map((y) => (
            <button key={y.key} role="tab" aria-selected={y === year}
              className={y === year ? 'grade-tab active' : 'grade-tab'} onClick={() => onYear(y.key)}>
              {y.label}
            </button>
          ))}
        </div>
      )}

      <div className="semester-bar">
      {terms.length > 1 && (
        <div className="semester-tabs" role="tablist" aria-label="Semester">
          {terms.map((t) => (
            <button key={t.key} role="tab" aria-selected={t === term}
              className={t === term ? 'semester-tab active' : 'semester-tab'} onClick={() => onSemester(t.key)}>
              {t.label}
              <small>{(() => { const n = visibleCourses(t.courses, prefs).length; return `${n} ${n === 1 ? 'course' : 'courses'}` })()}</small>
            </button>
          ))}
        </div>
      )}
      {onEditSemesters && report.courses.length > 0 && (
        <button className="pill ghost edit-semesters" onClick={onEditSemesters}>Edit semesters</button>
      )}
      </div>

      {report.courses.length === 0 && <p className="empty">TeachAssist didn't list any courses for you.</p>}
      {hidden > 0 && (
        <p className="hidden-note">
          {hidden} {hidden === 1 ? 'course' : 'courses'} hidden
          {onEditSemesters && prefs.hiddenCourses.some((code) => all.some((c) => c.code === code)) && <> · <button className="link-btn inline" onClick={onEditSemesters}>Edit courses</button></>}
          {onSettings && <> · <button className="link-btn inline" onClick={onSettings}>Settings</button></>}
        </p>
      )}

      <div className="course-grid">
        {courses.map((c) => {
          const value = displayMark(c)
          const ended = !!c.end && c.end < new Date().toISOString().slice(0, 10)
          const label = calculatedMark(c) != null || c.mark != null ? (ended ? 'Final' : 'Current') : c.final != null ? 'Final' : c.midterm != null ? 'Midterm' : ''
          const clickable = !!c.assignments?.length
          return (
            <button key={c.code + c.block} className={`course${c.dropped ? ' dropped' : ''}`}
              onClick={() => clickable && onOpen(c)} disabled={!clickable}>
              <MarkRing value={value} />
              <div className="course-info">
                <strong>{c.name || c.code}</strong>
                <span>
                  {c.code}{c.block && ` · ${c.block}`}{c.room && ` · Rm ${c.room}`}
                  {c.archived && <small className="saved-tag" title="TeachAssist no longer lists this course. This is the copy saved on this device.">Saved</small>}
                </span>
                <em className={value == null ? 'note' : undefined}>
                  {c.dropped ? 'Dropped' : value != null ? `${label} ${formatMark(value)}` : (c.markNote || 'No mark yet')}
                </em>
              </div>
              {clickable && <span className="chev" aria-hidden="true">›</span>}
            </button>
          )
        })}
      </div>
    </section>
  )
}

/* -------------------------------------------------------- course detail */

const CAT_ORDER = ['K', 'T', 'C', 'A', 'O', 'F'] as const

export function CourseDetail({ course, onBack }: { course: Course; onBack: () => void }) {
  const history = markHistory(course)
  // Each category's mark comes from the assignments (exact decimals); TeachAssist's own figure is the fallback.
  const weights = (course.weights ?? [])
    .map((w) => ({ ...w, achievement: categoryMark(course, w) }))
    .filter((w) => w.achievement != null || (w.weight ?? 0) > 0 || (w.category === 'F' && w.courseWeight))

  return (
    <section className="detail">
      <button className="back" onClick={onBack}>‹ Courses</button>
      <div className="detail-head">
        <MarkRing value={displayMark(course)} size={96} stroke={9} />
        <div>
          <h2>{course.name || course.code}</h2>
          <p>{course.code}{course.block && ` · ${course.block}`}{course.room && ` · Rm ${course.room}`}</p>
        </div>
      </div>

      {weights.length > 0 && (
        <div className="cats">
          {weights.map((w) => (
            <div key={w.category} className={`cat cat-${w.category}${w.achievement == null ? ' empty' : ''}`}>
              <span>{categoryName(course, w.category)}</span>
              <strong>{formatMark(w.achievement)}</strong>
              <div className="bar"><i style={{ width: `${w.achievement ?? 0}%` }} /></div>
              <small>{w.weight != null && course.format !== 'expectations' ? `${w.weight}% weight` : w.courseWeight != null ? `${w.courseWeight}% of course` : ''}{w.achievement == null ? ' · no marks yet' : ''}</small>
            </div>
          ))}
        </div>
      )}

      {history.length >= 2 && <MarkChart points={history} />}

      <h3 className="section-label">Assignments</h3>
      <div className="assignments">
        {(course.assignments ?? []).map((a) => (
          <article key={a.name} className="assignment">
            <h4>{a.name}</h4>
            <div className="chips">
              {CAT_ORDER.flatMap((k) => a.marks.filter((m) => m.category === k)).map((m, i) => {
                const p = percent(m)
                return (
                  <span key={i} className={`chip cat-${m.category}`} title={m.expectation ? `Overall expectation ${m.expectation}` : CATEGORY_NAMES[m.category]}>
                    <b>{m.expectation ?? m.category}</b>
                    {m.get == null ? `– / ${m.total}` : `${m.get} / ${m.total}`}
                    {p != null && <i>{shortPercent(p)}</i>}
                    {m.weight !== 1 && <small>×{m.weight}</small>}
                  </span>
                )
              })}
              {a.marks.length === 0 && <span className="chip muted">Not marked yet</span>}
            </div>
            {a.feedback && <p className="feedback">{a.feedback}</p>}
          </article>
        ))}
      </div>
    </section>
  )
}

/* ------------------------------------------------------- semester editor */

const PLACEMENT_OPTIONS: { id: Placement; label: string }[] = [
  { id: 'S1', label: 'Sem 1' },
  { id: 'S2', label: 'Sem 2' },
  { id: 'both', label: 'Both' },
]

const AUTO_LABEL: Record<Placement, string> = { S1: 'Semester 1', S2: 'Semester 2', both: 'both semesters' }

/** Pick which semester each course is in. Changes apply (and are saved) straight away. */
export function SemesterEditor({ courses, overrides, onChange, hidden, onHiddenChange, onClose }: {
  courses: Course[]
  overrides: SemesterOverrides
  onChange: (next: SemesterOverrides) => void
  /** Codes of courses you hid. */
  hidden: string[]
  onHiddenChange: (next: string[]) => void
  onClose: () => void
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  // One row per course code (a course can appear twice in TeachAssist's list).
  const rows = courses.filter((c, i) => courses.findIndex((x) => x.code === c.code) === i)

  const setHidden = (c: Course, hide: boolean) =>
    onHiddenChange(hide ? [...hidden.filter((h) => h !== c.code), c.code] : hidden.filter((h) => h !== c.code))

  function set(c: Course, p: Placement) {
    if (hidden.includes(c.code)) setHidden(c, false)
    const next = { ...overrides }
    if (p === autoPlacement(c)) delete next[c.code] // back to what the dates say
    else next[c.code] = p
    onChange(next)
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet semester-editor" role="dialog" aria-modal="true" aria-labelledby="sem-title" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grip" aria-hidden="true" />
        <h2 id="sem-title">Edit semesters</h2>
        <p className="sheet-sub">Choose which semester each course belongs to, or hide it. Saved on this device.</p>

        <ul className="sem-rows">
          {rows.map((c) => {
            const auto = autoPlacement(c)
            const isHidden = hidden.includes(c.code)
            const current = isHidden ? null : overrides[c.code] ?? auto
            const changed = c.code in overrides
            return (
              <li key={c.code} className={isHidden ? 'is-hidden' : undefined}>
                <div className="sem-course">
                  <strong>{c.name || c.code}</strong>
                  <span>
                    {c.code}
                    {isHidden
                      ? ' · hidden from your marks'
                      : changed
                      ? <> · <button className="link-btn inline" onClick={() => {
                          const next = { ...overrides }
                          delete next[c.code]
                          onChange(next)
                        }}>Reset</button></>
                      : auto ? ` · from dates: ${AUTO_LABEL[auto]}` : ' · no dates'}
                  </span>
                </div>
                <div className="sem-choice" role="radiogroup" aria-label={`Semester for ${c.name || c.code}`}>
                  {PLACEMENT_OPTIONS.map((o) => (
                    <button key={o.id} role="radio" aria-checked={current === o.id}
                      className={current === o.id ? 'selected' : ''} onClick={() => set(c, o.id)}>
                      {o.label}
                    </button>
                  ))}
                  <button role="radio" aria-checked={isHidden} className={isHidden ? 'selected hide' : 'hide'}
                    onClick={() => setHidden(c, !isHidden)} title={isHidden ? 'Show this course again' : 'Hide this course'}>
                    Hide
                  </button>
                </div>
              </li>
            )
          })}
        </ul>

        <div className="sem-actions">
          {(Object.keys(overrides).length > 0 || hidden.length > 0) && (
            <button className="pill ghost" onClick={() => {
              onChange({})
              onHiddenChange([])
            }}>Reset all</button>
          )}
          <button className="cta" onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  )
}

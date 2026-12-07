import { CATEGORY_NAMES, type ApiError, type CategoryKey, type CategoryWeight, type Course, type Mark, type Report } from '../server/types.ts'

export type { Course, Report } from '../server/types.ts'
export { CATEGORY_NAMES } from '../server/types.ts'

/** An error from better assist's TeachAssist API; status 401 means the login is wrong. */
export class ReportError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

export async function fetchReport(username: string, password: string): Promise<Report> {
  let res: Response
  try {
    res = await fetch('/api/teachassist', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username, password }),
    })
  } catch {
    throw new Error('Could not reach better assist. Check your connection.')
  }
  const data = (await res.json().catch(() => null)) as Report | ApiError | null
  if (!res.ok || !data || 'error' in data) {
    throw new ReportError(data && 'error' in data ? data.error : 'Something went wrong. Try again.', res.status)
  }
  return data
}

/**
 * Average for one category, worked out from the assignments the way TeachAssist does:
 * each mark counts by its weight, and "no weight" (0) or unmarked items don't count.
 */
export function categoryAverage(course: Course, category: CategoryKey): number | null {
  let earned = 0
  let possible = 0
  for (const a of course.assignments ?? []) {
    for (const m of a.marks) {
      if (m.category !== category || m.get == null || !m.total || m.weight <= 0) continue
      earned += (m.get / m.total) * m.weight
      possible += m.weight
    }
  }
  return possible ? (earned / possible) * 100 : null
}

/**
 * Mark to show for a category. Classic courses: worked out from the assignments.
 * Newer (expectation) courses: TeachAssist's own "Term Work" figure, else worked out.
 */
export function categoryMark(course: Course, w: CategoryWeight): number | null {
  if (!course.assignments?.length) return w.achievement
  if (course.format === 'expectations') return w.achievement ?? categoryAverage(course, w.category)
  return categoryAverage(course, w.category)
}

/** Category label; newer courses have one "Term work" bucket instead of K/T/C/A. */
export const categoryName = (course: Course, k: CategoryKey) =>
  course.format === 'expectations' && k === 'O' ? 'Term work' : CATEGORY_NAMES[k]

const TERM: CategoryKey[] = ['K', 'T', 'C', 'A', 'O']

/**
 * Course mark with full decimals, from the assignments and the category weights.
 * Term work counts by category weight (empty categories are left out); the final
 * counts for its share of the course once it has a mark.
 */
export function calculatedMark(course: Course): number | null {
  const weights = course.weights
  if (!weights?.length || !course.assignments?.length) return null
  let sum = 0
  let total = 0
  for (const w of weights) {
    if (!TERM.includes(w.category) || !w.weight) continue
    const avg = categoryMark(course, w)
    if (avg == null) continue
    sum += avg * w.weight
    total += w.weight
  }
  const term = total ? sum / total : null
  const final = categoryAverage(course, 'F')
  const finalShare = weights.find((w) => w.category === 'F')?.courseWeight ?? 30
  if (final == null) return term
  if (term == null) return final
  return term * (1 - finalShare / 100) + final * (finalShare / 100)
}

/** The number to show for a course: calculated with decimals, else TeachAssist's current, final or midterm mark. */
export const displayMark = (c: Course) => (c.dropped ? null : calculatedMark(c)) ?? c.mark ?? c.final ?? c.midterm

export function average(courses: Course[]) {
  const marks = courses.filter((c) => !c.dropped).map(displayMark).filter((m): m is number => m != null)
  return marks.length ? marks.reduce((a, b) => a + b, 0) / marks.length : null
}

export const percent = (m: Mark) => (m.get == null || !m.total ? null : (m.get / m.total) * 100)

export const formatMark = (n: number | null, digits = 1) => (n == null ? '—' : `${n.toFixed(digits)}%`)

/** Mark for the ring: always one decimal, like TeachAssist (87.4, 90.0). */
export const ringMark = (n: number) => n.toFixed(1)

/** Assignment percentage: up to one decimal, no trailing ".0" (90%, 87.5%). */
export function shortPercent(n: number) {
  const r = Math.round(n * 10) / 10
  return `${Number.isInteger(r) ? r.toFixed(0) : r.toFixed(1)}%`
}

/* -------------------------------------------------------------- semesters */

export interface Semester {
  /** e.g. "2026-S1" */
  key: string
  /** School year the semester belongs to, e.g. 2026 for 2026–27. */
  year: number
  term: 1 | 2
  label: string
  courses: Course[]
}

/** Ontario semesters: Semester 1 runs Sept–Jan, Semester 2 Feb–June. */
function termOf(date: string): { year: number; term: 1 | 2 } | null {
  const m = /^(\d{4})-(\d{2})-\d{2}$/.exec(date)
  if (!m) return null
  const y = Number(m[1])
  const month = Number(m[2])
  if (month >= 8) return { year: y, term: 1 }
  if (month === 1) return { year: y - 1, term: 1 }
  return { year: y - 1, term: 2 }
}

/** School year a course belongs to (2026 for 2026–27), from its dates. */
export const schoolYearOf = (c: Course) =>
  (c.start ? termOf(c.start)?.year : undefined) ?? (c.end ? termOf(c.end)?.year : undefined)

/** Which semester(s) a course is in. */
export type Placement = 'S1' | 'S2' | 'both'

/** Your own semester choices, by course code (e.g. "SPH4U1-02"). They win over the dates. */
export type SemesterOverrides = Record<string, Placement>

/** Where a course goes by its TeachAssist dates; null when it has no dates. */
export function autoPlacement(c: Course): Placement | null {
  const start = c.start ? termOf(c.start) : null
  if (!start) return null
  const end = c.end ? termOf(c.end) : null
  if (start.term === 1 && end && end.year === start.year && end.term === 2) return 'both'
  return start.term === 1 ? 'S1' : 'S2'
}

/** Your choice for a course if you made one, else where its dates put it. */
export const placementOf = (c: Course, overrides: SemesterOverrides = {}) => overrides[c.code] ?? autoPlacement(c)

/**
 * Courses grouped by semester, in order (Semester 1, then Semester 2).
 * Full-year courses (Sept–June) show in both. Your own choices win over the dates.
 * Courses with no dates and no choice go with the newest semester.
 */
export function semesters(courses: Course[], overrides: SemesterOverrides = {}): Semester[] {
  const groups = new Map<string, Semester>()
  const add = (year: number, term: 1 | 2, c: Course) => {
    const key = `${year}-S${term}`
    let g = groups.get(key)
    if (!g) groups.set(key, (g = { key, year, term, label: `Semester ${term}`, courses: [] }))
    if (!g.courses.includes(c)) g.courses.push(c)
  }

  // The school year each course belongs to; undated courses use the newest one.
  const yearOf = schoolYearOf
  const years = courses.map(yearOf).filter((y): y is number => y != null)
  const newest = years.length ? Math.max(...years) : null

  const unplaced: Course[] = []
  for (const c of courses) {
    const placement = placementOf(c, overrides)
    const year = yearOf(c) ?? newest
    if (!placement || year == null) {
      unplaced.push(c)
      continue
    }
    if (placement !== 'S2') add(year, 1, c)
    if (placement !== 'S1') add(year, 2, c)
  }

  const list = [...groups.values()].sort((a, b) => a.year - b.year || a.term - b.term)
  if (unplaced.length) {
    if (list.length) list[list.length - 1].courses.push(...unplaced)
    else list.push({ key: 'all', year: 0, term: 1, label: 'Courses', courses: unplaced })
  }
  // Name the school year only when TeachAssist lists more than one.
  if (new Set(list.map((s) => s.year)).size > 1) {
    for (const s of list) if (s.year) s.label += ` · ${s.year}–${String(s.year + 1).slice(2)}`
  }
  return list
}

/** The semester happening now (by today's date), else the newest one. */
export function currentSemester(list: Semester[], today = new Date()): Semester | null {
  const iso = today.toISOString().slice(0, 10)
  const now = termOf(iso)
  return list.find((s) => now && s.year === now.year && s.term === now.term) ?? list[list.length - 1] ?? null
}

/* ---------------------------------------------------------------- filters */

/** A spare period: TeachAssist lists it like a course, named or coded "Spare". */
export const isSpare = (c: Course) => /\bspare\b/i.test(`${c.code} ${c.name}`)

/** Courses to list, after the courses you hid and the "Hide courses with no mark" / "Show spares" settings. */
export function visibleCourses(
  courses: Course[],
  opts: { hideUnmarked: boolean; showSpares: boolean; hiddenCourses?: string[] },
) {
  return courses.filter((c) => {
    if (opts.hiddenCourses?.includes(c.code)) return false
    if (isSpare(c)) return opts.showSpares
    return !(opts.hideUnmarked && displayMark(c) == null)
  })
}

/* ------------------------------------------------------- mark over time */

export interface MarkPoint {
  /** The assignment that was just added. */
  name: string
  /** Course mark counting this assignment and everything before it. */
  mark: number
  /** Change from the previous point (null for the first). */
  change: number | null
}

/**
 * How the course mark moved as each assignment was marked, oldest first
 * (TeachAssist lists assignments in the order they were entered).
 * Assignments that don't count (unmarked, or weight 0) are skipped.
 */
export function markHistory(course: Course): MarkPoint[] {
  const assignments = course.assignments ?? []
  if (!course.weights?.length || !assignments.length) return []
  // Work everything out from the assignments, not TeachAssist's current summary figures.
  const weights = course.weights.map((w) => ({ ...w, achievement: null }))

  const points: MarkPoint[] = []
  for (let i = 0; i < assignments.length; i++) {
    const counts = assignments[i].marks.some((m) => m.get != null && m.total > 0 && m.weight > 0)
    if (!counts) continue
    const mark = calculatedMark({ ...course, weights, assignments: assignments.slice(0, i + 1) })
    if (mark == null) continue
    const prev = points.at(-1)?.mark
    points.push({ name: assignments[i].name, mark, change: prev == null ? null : mark - prev })
  }
  return points
}

/* ------------------------------------------------------------ grades */

/** Grade level from an Ontario course code: the digit after the subject letters (SPH4U → 12, ICS3U → 11). */
export function courseGrade(code: string): number | null {
  const m = /^[A-Z]{3}([1-4])/.exec(code.toUpperCase())
  return m ? 8 + Number(m[1]) : null
}

export interface SchoolYear {
  /** e.g. "2026" for 2026–27; "all" when no course has dates. */
  key: string
  year: number | null
  /** The grade you were in: the level most of that year's courses are at. */
  grade: number | null
  label: string
  courses: Course[]
}

/**
 * Courses split by school year, oldest first, each labelled with your grade that year.
 * The grade is the level most of the year's courses are at (ties go to the higher one),
 * so taking one Grade 11 course in Grade 12 doesn't make a separate grade.
 * Courses without dates (and lunch, homeroom...) go with the newest year.
 */
export function schoolYears(courses: Course[]): SchoolYear[] {
  const byYear = new Map<number | null, Course[]>()
  const years = courses.map(schoolYearOf).filter((y): y is number => y != null)
  const newest = years.length ? Math.max(...years) : null
  for (const c of courses) {
    const y = schoolYearOf(c) ?? newest
    byYear.set(y, [...(byYear.get(y) ?? []), c])
  }
  const list: SchoolYear[] = [...byYear.entries()].map(([year, list]) => {
    const counts = new Map<number, number>()
    for (const c of list) {
      const g = courseGrade(c.code)
      if (g) counts.set(g, (counts.get(g) ?? 0) + 1)
    }
    const grade = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] ?? null
    const span = year != null ? `${year}–${String(year + 1).slice(2)}` : ''
    return {
      key: year != null ? String(year) : 'all',
      year,
      grade,
      label: grade ? `Grade ${grade}` : span || 'Courses',
      courses: list,
    }
  })
  list.sort((a, b) => (a.year ?? 0) - (b.year ?? 0))
  // Two years that work out to the same grade (repeating a year): add the school year.
  for (const y of list) {
    if (y.grade && y.year != null && list.filter((o) => o.grade === y.grade).length > 1) {
      y.label += ` · ${y.year}–${String(y.year + 1).slice(2)}`
    }
  }
  return list
}

/** The school year happening now, else the newest one. */
export function currentSchoolYear(list: SchoolYear[], today = new Date()): SchoolYear | null {
  const now = termOf(today.toISOString().slice(0, 10))
  return list.find((y) => now && y.year === now.year) ?? list[list.length - 1] ?? null
}

/* ----------------------------------------------------- saved courses */

const courseKey = (c: Course) => `${c.code}|${c.start ?? ''}`

/**
 * Past courses kept on this device, merged with what TeachAssist lists now.
 * TeachAssist only shows recent courses; anything it stops listing stays here.
 * A course TeachAssist still lists always uses the fresh copy.
 */
export function mergeSaved(saved: Course[], fresh: Course[]): Course[] {
  const freshKeys = new Set(fresh.map(courseKey))
  const kept = saved.filter((c) => !freshKeys.has(courseKey(c))).map((c) => ({ ...c, archived: true }))
  return [...kept, ...fresh.map(({ archived: _drop, ...c }) => c)]
}

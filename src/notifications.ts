// Notifications: what changed in TeachAssist since the last time marks were loaded.
import { displayMark, percent, type Report } from './teachassist.ts'
import type { Assignment, Mark } from '../server/types.ts'

export interface Notice {
  id: string
  /** When better assist noticed the change (ISO time). */
  at: string
  courseCode: string
  courseName: string
  /** e.g. "New mark: Unit 2 Test" */
  title: string
  /** e.g. "Unit 2 Test 85% · course 84.0% → 84.6%" */
  detail: string
  /** Course mark change, when there is one (for the up/down colour). */
  change: number | null
  read: boolean
}

const KEEP = 50

/** Percent for an assignment (all its counted marks together), or null if nothing is marked. */
function assignmentPercent(marks: Mark[]) {
  let got = 0
  let total = 0
  for (const m of marks) {
    if (m.get == null || !m.total) continue
    got += m.get
    total += m.total
  }
  return total ? (got / total) * 100 : null
}

const isMarked = (a: Assignment) => a.marks.some((m) => percent(m) != null)

const fmt = (n: number) => `${n.toFixed(1)}%`
const pct = (n: number) => `${Math.round(n * 10) / 10}%`

/**
 * Compare two reports and describe what's new: newly marked assignments and course mark changes.
 * One notice per course. Courses in `ignore` (ones you hid) are skipped.
 */
export function diffReports(before: Report, after: Report, ignore: string[] = [], now = new Date()): Notice[] {
  const notices: Notice[] = []
  const old = new Map(before.courses.map((c) => [c.code, c]))

  for (const course of after.courses) {
    if (ignore.includes(course.code) || course.dropped) continue
    const prev = old.get(course.code)
    if (!prev) continue // a new course appearing isn't a mark

    // Assignments that are marked now but weren't (new, or newly marked).
    const wasMarked = new Set((prev.assignments ?? []).filter(isMarked).map((a) => a.name))
    const fresh = (course.assignments ?? []).filter((a) => isMarked(a) && !wasMarked.has(a.name))

    const before = displayMark(prev)
    const after = displayMark(course)
    const change = before != null && after != null && Math.abs(after - before) >= 0.05 ? after - before : null
    if (!fresh.length && change == null && !(before == null && after != null)) continue

    const name = course.name || course.code
    const parts: string[] = []
    for (const a of fresh.slice(0, 3)) {
      const p = assignmentPercent(a.marks)
      parts.push(p == null ? a.name : `${a.name} ${pct(p)}`)
    }
    if (fresh.length > 3) parts.push(`+${fresh.length - 3} more`)
    if (after != null) parts.push(before != null && change != null ? `course ${fmt(before)} → ${fmt(after)}` : `course ${fmt(after)}`)

    const title = fresh.length === 1
      ? `New mark: ${fresh[0].name}`
      : fresh.length > 1
        ? `${fresh.length} new marks`
        : before == null ? 'Your mark is posted' : 'Your mark changed'

    notices.push({
      id: `${course.code}-${now.getTime()}`,
      at: now.toISOString(),
      courseCode: course.code,
      courseName: name,
      title,
      detail: parts.join(' · '),
      change,
      read: false,
    })
  }
  return notices
}

/** Newest first, capped so the list doesn't grow forever. */
export const addNotices = (list: Notice[], fresh: Notice[]) => [...fresh, ...list].slice(0, KEEP)

/** "just now", "5 min ago", "3 h ago", "2 days ago", else a date. */
export function timeAgo(iso: string, now = new Date()) {
  const s = Math.max(0, (now.getTime() - new Date(iso).getTime()) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  if (s < 7 * 86400) return `${Math.floor(s / 86400)} day${s < 2 * 86400 ? '' : 's'} ago`
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

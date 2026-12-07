// Logs into YRDSB TeachAssist (ta.yrdsb.ca) for a student and reads their
// courses and marks out of the HTML pages. TeachAssist has no official API,
// so this follows the same pages a browser would. Credentials are only used
// for the login request: never stored, logged or returned.

import { parse, type HTMLElement } from 'node-html-parser'
import type { Assignment, CategoryKey, CategoryWeight, Course, Mark, Report } from './types.ts'

const BASE = 'https://ta.yrdsb.ca/live/'
const LOGIN_URL = BASE + 'index.php'
const STUDENTS_URL = BASE + 'students/'
const TIMEOUT_MS = 15_000
const HOST = 'ta.yrdsb.ca'

const isTeachAssist = (url: string) => {
  const u = new URL(url)
  return u.protocol === 'https:' && u.hostname === HOST
}

export class TeachAssistError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.name = 'TeachAssistError'
    this.status = status
  }
}

// TeachAssist colours each mark category's cells.
const COLOR_TO_CATEGORY: Record<string, CategoryKey> = {
  ffffaa: 'K',
  c0fea4: 'T',
  afafff: 'C',
  ffd490: 'A',
  eeeeee: 'O',
  dedede: 'F',
  cccccc: 'F',
}

/* ------------------------------------------------------------------ http */

type Jar = Map<string, string>

function cookieHeader(jar: Jar) {
  return [...jar].map(([k, v]) => `${k}=${v}`).join('; ')
}

function storeCookies(jar: Jar, res: Response) {
  for (const raw of res.headers.getSetCookie()) {
    const pair = raw.split(';', 1)[0]
    const eq = pair.indexOf('=')
    if (eq <= 0) continue
    const name = pair.slice(0, eq).trim()
    const value = pair.slice(eq + 1).trim()
    if (!value || value === 'deleted') jar.delete(name)
    else jar.set(name, value)
  }
}

async function decode(res: Response) {
  const charset = /charset=([^;]+)/i.exec(res.headers.get('content-type') ?? '')?.[1]?.trim()
  const bytes = await res.arrayBuffer()
  try {
    return new TextDecoder(charset || 'utf-8').decode(bytes)
  } catch {
    return new TextDecoder('utf-8').decode(bytes)
  }
}

/** Fetches a page, following redirects by hand so cookies set on every hop are kept. */
async function request(url: string, jar: Jar, init: { method?: string; body?: URLSearchParams } = {}) {
  let current = url
  let method = init.method ?? 'GET'
  let body: URLSearchParams | undefined = init.body

  for (let hop = 0; hop < 8; hop++) {
    const headers: Record<string, string> = {
      'user-agent': 'Mozilla/5.0 (compatible; BetterAssist)',
      accept: 'text/html,application/xhtml+xml',
    }
    if (!isTeachAssist(current)) throw new TeachAssistError('TeachAssist sent us somewhere unexpected.', 502)
    if (jar.size) headers.cookie = cookieHeader(jar)
    if (body) headers['content-type'] = 'application/x-www-form-urlencoded'

    let res: Response
    try {
      res = await fetch(current, {
        method,
        body,
        headers,
        redirect: 'manual',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
    } catch {
      throw new TeachAssistError('Could not reach TeachAssist. Check your connection and try again.', 502)
    }
    storeCookies(jar, res)

    const location = res.headers.get('location')
    if (res.status >= 300 && res.status < 400 && location) {
      current = new URL(location, current).toString()
      method = 'GET'
      body = undefined
      continue
    }
    if (!res.ok) throw new TeachAssistError(`TeachAssist returned an error (${res.status}). Try again later.`, 502)
    return { html: await decode(res), url: current }
  }
  throw new TeachAssistError('TeachAssist redirected too many times.', 502)
}

/* --------------------------------------------------------------- helpers */

const clean = (s: string) =>
  s.replace(/&nbsp;/g, ' ').replace(/ /g, ' ').replace(/\s+/g, ' ').trim()

const num = (s: string | undefined) => {
  if (s == null) return null
  const n = parseFloat(s)
  return Number.isFinite(n) ? n : null
}

const color = (el: HTMLElement) => (el.getAttribute('bgcolor') ?? '').replace('#', '').toLowerCase()

/** Direct <tr> children of a table (skipping rows of nested tables). */
function rowsOf(table: HTMLElement): HTMLElement[] {
  const rows: HTMLElement[] = []
  for (const child of table.children) {
    if (child.tagName === 'TR') rows.push(child)
    else if (['TBODY', 'THEAD', 'TFOOT'].includes(child.tagName)) rows.push(...child.children.filter((c) => c.tagName === 'TR'))
  }
  return rows
}

const cellsOf = (row: HTMLElement) => row.children.filter((c) => c.tagName === 'TD' || c.tagName === 'TH')

/* ------------------------------------------------------------ login page */

export function isReportsPage(html: string) {
  const title = clean(parse(html).querySelector('title')?.text ?? '')
  return /student reports/i.test(title)
}

async function login(username: string, password: string, jar: Jar) {
  const body = new URLSearchParams({ username, password, subject_id: '0', submit: 'Login' })
  const page = await request(LOGIN_URL, jar, { method: 'POST', body })
  if (isReportsPage(page.html)) return page

  const text = clean(parse(page.html).text)
  if (/access denied/i.test(text)) throw new TeachAssistError('TeachAssist denied access to this account.', 403)
  throw new TeachAssistError('Your student number or password is incorrect.', 401)
}

/* ------------------------------------------------------ course list page */

/** Course rows plus the link to each course's report (kept server-side only). */
function parseCourseRows(html: string): { course: Course; href: string }[] {
  const root = parse(html)
  const table = root.querySelectorAll('table').find((t) => t.getAttribute('width') === '85%')
  if (!table) throw new TeachAssistError('Could not read your course list from TeachAssist.', 502)

  const courses: { course: Course; href: string }[] = []
  for (const row of rowsOf(table)) {
    const cells = cellsOf(row)
    if (cells.length < 3 || row.querySelector('th')) continue
    const info = clean(cells[0].text)
    if (!info || /course name/i.test(info)) continue

    const dates = clean(cells[1].text)
    const markCell = cells[2]
    const markText = clean(markCell.text)
    const link = markCell.querySelectorAll('a').find((a) => /subject_id=/.test(a.getAttribute('href') ?? ''))
    const href = link?.getAttribute('href') ?? ''
    const [start, end] = dates.match(/\d{4}-\d{2}-\d{2}/g) ?? []

    const mark = num(/current mark\s*=\s*([\d.]+)\s*%/i.exec(markText)?.[1])
    const midterm = num(/midterm mark\s*:?\s*([\d.]+)\s*%/i.exec(markText)?.[1])
    const final = num(/final mark\s*:?\s*([\d.]+)\s*%/i.exec(markText)?.[1])

    courses.push({ href, course: {
      id: /subject_id=(\d+)/.exec(href)?.[1] ?? null,
      code: /[A-Z0-9.]{5,6}-\d{2}/.exec(info)?.[0] ?? info.split(':')[0].trim(),
      name: /^[^:]*:\s*(?!\s|Block:)(.+?)(?:\s+Block:|\s+rm\.|$)/i.exec(info)?.[1]?.trim() ?? '',
      block: /Block:\s*(\S+)/i.exec(info)?.[1] ?? '',
      room: /rm\.\s*(.+)$/i.exec(info)?.[1]?.trim() ?? '',
      start: start ?? null,
      end: end ?? null,
      dropped: /dropped/i.test(dates),
      mark,
      midterm,
      final,
      markNote: mark == null && midterm == null && final == null ? markText : '',
      assignments: null,
      weights: null,
    } })
  }
  return courses
}

export function parseCourseList(html: string): Course[] {
  return parseCourseRows(html).map((r) => r.course)
}

/* --------------------------------------------------- course report page */

function parseMark(category: CategoryKey, text: string): Mark | null {
  const t = clean(text)
  if (!t || /^no mark$/i.test(t)) return null
  const m = /([\d.]*)\s*\/\s*([\d.]+)/.exec(t)
  if (!m) return null
  const total = num(m[2])
  if (total == null) return null
  const weight = /no weight/i.test(t) ? 0 : (num(/weight\s*=\s*([\d.]+)/i.exec(t)?.[1]) ?? 1)
  return { category, get: num(m[1]), total, weight }
}

export interface CourseDetailPage {
  assignments: Assignment[]
  weights: CategoryWeight[]
  format: 'categories' | 'expectations'
}

/** Text of the first table after an <h2> heading, or null if the heading isn't there. */
function tableAfterHeading(html: string, heading: RegExp): HTMLElement | null {
  const start = html.search(heading)
  if (start < 0) return null
  const open = html.indexOf('<table', start)
  const close = html.indexOf('</table>', open)
  if (open < 0 || close < 0) return null
  return parse(html.slice(open, close + '</table>'.length)).querySelector('table')
}

/**
 * Newer TeachAssist courses ("Overall Expectation" reports, viewReportOE.php):
 * one row per task and expectation: Task | Expectation | Mark | / Out of | Weight | Feedback.
 * A task assessed on several expectations has several rows with the same name.
 */
export function parseExpectationReport(html: string): CourseDetailPage | null {
  const table = tableAfterHeading(html, /<h2[^>]*>\s*Assessment Tasks\s*<\/h2>/i)
  if (!table) return null

  const byName = new Map<string, Assignment>()
  for (const row of rowsOf(table)) {
    const cells = cellsOf(row)
    if (cells.length < 5 || row.querySelector('th')) continue
    const [nameCell, expCell, markCell, outOfCell, weightCell, feedbackCell] = cells
    const name = clean(nameCell.text)
    if (!name) continue
    const total = num(/([\d.]+)/.exec(clean(outOfCell.text))?.[1])
    if (!total) continue

    let task = byName.get(name)
    if (!task) {
      task = { name, feedback: '', marks: [] }
      byName.set(name, task)
    }
    task.marks.push({
      category: 'O',
      get: num(/([\d.]+)/.exec(clean(markCell.text))?.[1]),
      total,
      weight: num(/([\d.]+)/.exec(clean(weightCell.text))?.[1]) ?? 0,
      expectation: clean(expCell.text).replace(/\.$/, '') || undefined,
    })
    const feedback = feedbackCell ? clean(feedbackCell.text) : ''
    if (feedback && !task.feedback.includes(feedback)) task.feedback = task.feedback ? `${task.feedback} ${feedback}` : feedback
  }

  // "Term Work {65} = 87.4%": the term mark and the term's share of the course.
  const term = /Term Work\s*\{\s*([\d.]+)\s*\}\s*=\s*([\d.]+)\s*%/i.exec(clean(parse(html).text))
  const termShare = num(term?.[1]) ?? 70
  const weights: CategoryWeight[] = [
    { category: 'O', weight: 100, courseWeight: termShare, achievement: num(term?.[2]) },
    { category: 'F', weight: null, courseWeight: Math.round((100 - termShare) * 10) / 10, achievement: null },
  ]

  // Number repeated task names the same way as the classic report.
  const assignments: Assignment[] = []
  const seen = new Map<string, number>()
  for (const a of byName.values()) {
    const count = (seen.get(a.name) ?? 0) + 1
    seen.set(a.name, count)
    assignments.push(count > 1 ? { ...a, name: `${a.name} (${count})` } : a)
  }
  return { assignments, weights, format: 'expectations' }
}

export function parseCourseReport(html: string): CourseDetailPage {
  const root = parse(html)
  const tables = root.querySelectorAll('table')

  // Assignments: the big bordered table whose name cells span two rows (mark row + feedback row).
  const evalTable = tables.find(
    (t) =>
      t.getAttribute('border') === '1' &&
      t.getAttribute('cellpadding') === '3' &&
      t.getAttribute('width') === '100%' &&
      t.querySelector('td[rowspan="2"]'),
  )

  const assignments: Assignment[] = []
  const seen = new Map<string, number>()
  if (evalTable) {
    const rows = rowsOf(evalTable)
    for (let i = 0; i < rows.length; i++) {
      const cells = cellsOf(rows[i])
      const nameCell = cells.find((c) => c.getAttribute('rowspan') === '2')
      if (!nameCell) continue

      let name = clean(nameCell.text) || 'Untitled'
      const count = (seen.get(name) ?? 0) + 1
      seen.set(name, count)
      if (count > 1) name = `${name} (${count})`

      const marks: Mark[] = []
      for (const cell of cells) {
        const category = COLOR_TO_CATEGORY[color(cell)]
        if (!category) continue
        // A category cell holds a small table with one row per mark.
        const inner = cell.querySelectorAll('tr')
        const parts = inner.length ? inner.map((r) => r.text) : [cell.text]
        for (const part of parts) {
          const mark = parseMark(category, part)
          if (mark) marks.push(mark)
        }
      }

      const next = rows[i + 1]
      const feedback = next && !cellsOf(next).some((c) => c.getAttribute('rowspan') === '2')
        ? clean(next.text).replace(/^feedback:\s*/i, '')
        : ''
      assignments.push({ name, feedback, marks })
    }
  }

  // Category weighting table (rows coloured like the categories).
  const weights: CategoryWeight[] = []
  const weightTable = tables.find(
    (t) => t.getAttribute('cellpadding') === '3' && t.getAttribute('border') === '1' && t !== evalTable &&
      rowsOf(t).some((r) => COLOR_TO_CATEGORY[color(r)]),
  )
  if (weightTable) {
    for (const row of rowsOf(weightTable)) {
      const category = COLOR_TO_CATEGORY[color(row)]
      if (!category || weights.some((w) => w.category === category)) continue
      const values = cellsOf(row).slice(1).map((c) => num(/([\d.]+)\s*%/.exec(clean(c.text))?.[1]))
      // Normal rows: W, CW, SA. The Final row only has CW, SA.
      const [weight, courseWeight, achievement] =
        values.length >= 3 ? values : [null, values[0] ?? null, values[1] ?? null]
      weights.push({ category, weight, courseWeight, achievement })
    }
  }

  if (!assignments.length) {
    const newer = parseExpectationReport(html)
    if (newer) return newer
  }
  return { assignments, weights, format: 'categories' }
}

/* ---------------------------------------------------------------- public */

export async function getReport(username: string, password: string): Promise<Report> {
  const jar: Jar = new Map()
  const reports = await login(username, password, jar)
  const rows = parseCourseRows(reports.html)

  await Promise.all(
    rows.map(async ({ course, href }) => {
      if (!href || !isTeachAssist(new URL(href, STUDENTS_URL).toString())) return
      try {
        const url = new URL(href, STUDENTS_URL)
        let detail = parseCourseReport((await request(url.toString(), jar)).html)
        // Newer courses leave viewReport.php empty and keep their tasks on viewReportOE.php.
        if (!detail.assignments.length && /\/viewReport\.php$/i.test(url.pathname)) {
          url.pathname = url.pathname.replace(/viewReport\.php$/i, 'viewReportOE.php')
          const newer = parseExpectationReport((await request(url.toString(), jar)).html)
          if (newer) detail = newer
        }
        course.assignments = detail.assignments
        course.weights = detail.weights
        course.format = detail.format
      } catch {
        // Keep the course with its overall mark even if its report can't be read.
      }
    }),
  )

  return { fetchedAt: new Date().toISOString(), courses: rows.map((r) => r.course) }
}

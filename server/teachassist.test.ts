// Run: npm test
// Fixtures mimic TeachAssist's page structure (as used by existing open-source
// scrapers). They are not copies of real student pages.
import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { getReport, parseCourseList, parseCourseReport, parseExpectationReport, TeachAssistError } from './teachassist.ts'

const LIST_HTML = `<html><head><title>Student Reports</title></head><body>
<div class="green_border_message box"><div>
<table width="85%" border="0" cellspacing="0" cellpadding="5">
  <tr><th>Course Name</th><th>Date</th><th>Mark</th></tr>
  <tr>
    <td>MCR3U1-01 : Functions&nbsp;&nbsp;<br>Block: P1 - rm. 204</td>
    <td>2026-09-03 ~ 2027-01-31</td>
    <td><a href="viewReport.php?subject_id=123456&amp;student_id=999">current mark =  87.4%</a></td>
  </tr>
  <tr>
    <td>ENG3U1-02 : English<br>Block: P2 - rm. 118</td>
    <td>2026-09-03 ~ 2027-01-31</td>
    <td>Please see teacher for current status regarding achievement in the course</td>
  </tr>
  <tr>
    <td>SCH3U1-01 : Chemistry<br>Block: P3 - rm. 301</td>
    <td>2026-02-03 ~ 2026-06-26</td>
    <td><span>MIDTERM MARK: 78%</span><br><span>FINAL MARK: 82%</span></td>
  </tr>
  <tr>
    <td>FSF3U1-01 : Core French<br>Block: P4 - rm. 12</td>
    <td>2026-09-03 ~ Dropped on 2026-09-20</td>
    <td></td>
  </tr>
</table></div></div></body></html>`

const markCell = (color: string, ...marks: string[]) =>
  `<td bgcolor="${color}" align="center"><table width="100%" cellspacing="0" cellpadding="0" border="0">${marks
    .map((m) => `<tr><td align="center" id="${color}">${m}</td></tr>`)
    .join('')}</table></td>`

const REPORT_HTML = `<html><head><title>Student Reports</title></head><body>
<table border="1" cellpadding="3" cellspacing="0" width="100%">
  <tr><th>Assignment</th><th>Knowledge / Understanding</th><th>Thinking</th><th>Communication</th><th>Application</th><th>Other</th><th>Final</th></tr>
  <tr>
    <td rowspan="2">Unit 1 Test</td>
    ${markCell('ffffaa', '18 / 20 = 90%<br><font size="-2">weight=4</font>')}
    ${markCell('c0fea4', '8 / 10 = 80%<br><font size="-2">weight=2</font>')}
    ${markCell('afafff', '4.5 / 5 = 90%<br><font size="-2">no weight</font>')}
    ${markCell('ffd490', '9 / 10 = 90%<br><font size="-2">weight=3</font>', '7 / 10 = 70%<br><font size="-2">weight=1</font>')}
    <td bgcolor="eeeeee"></td>
    <td bgcolor="#dedede"></td>
  </tr>
  <tr><td colspan="6">Feedback: Great work on the proofs.</td></tr>
  <tr>
    <td rowspan="2">Quiz&nbsp;1</td>
    ${markCell('ffffaa', 'no mark')}
    ${markCell('c0fea4', ' / 10 = 0%<br><font size="-2">weight=1</font>')}
    <td bgcolor="afafff"></td><td bgcolor="ffd490"></td><td bgcolor="eeeeee"></td><td bgcolor="dedede"></td>
  </tr>
  <tr><td colspan="6"></td></tr>
  <tr>
    <td rowspan="2">Quiz 1</td>
    ${markCell('ffffaa', '5 / 5 = 100%<br><font size="-2">weight=1</font>')}
    <td bgcolor="c0fea4"></td><td bgcolor="afafff"></td><td bgcolor="ffd490"></td><td bgcolor="eeeeee"></td><td bgcolor="dedede"></td>
  </tr>
  <tr><td colspan="6"></td></tr>
</table>
<table border="0" cellpadding="5" cellspacing="0" width="100%"><tr><td>
  <table border="1" cellpadding="3" cellspacing="0">
    <tr><th>Category</th><th>Weighting</th><th>Course Weighting</th><th>Student Achievement</th></tr>
    <tr bgcolor="#ffffaa"><td>Knowledge/Understanding</td><td>30%</td><td>21%</td><td>90.0%</td></tr>
    <tr bgcolor="#c0fea4"><td>Thinking</td><td>20%</td><td>14%</td><td>80.0%</td></tr>
    <tr bgcolor="#afafff"><td>Communication</td><td>20%</td><td>14%</td><td>90.0%</td></tr>
    <tr bgcolor="#ffd490"><td>Application</td><td>30%</td><td>21%</td><td>85.0%</td></tr>
    <tr bgcolor="#eeeeee"><td>Other</td><td>0%</td><td>0%</td><td>&nbsp;</td></tr>
    <tr bgcolor="#cccccc"><td>Final/Culminating</td><td>30%</td><td>&nbsp;</td></tr>
  </table>
</td></tr></table>
</body></html>`

// Newer "Overall Expectation" course page (viewReportOE.php).
const OE_HTML = `<html><head><title>Student Reports</title></head><body>
<h2>Term Work {65} = 87.4%</h2>(total weights: 6)
<h2>Individualized Products</h2>
<table><tr><th>Recorded Time</th><th>Overall Expectation</th><th>Level</th><th>Weight</th><th></th></tr></table>
<h2>Assessment Tasks</h2>
<table>
  <tr><th>Task Name</th><th>Expectation</th><th>Mark</th><th></th><th>Weight</th><th>Feedback</th><th></th></tr>
  <tr><td><a name="Quest 1"></a> Quest&nbsp;1</a> </td><td>C2.</td><td>21.5</td><td>/&nbsp;24 </td><td> 2 </td><td> Nice work </td><td></td></tr>
  <tr><td><a name="Quest 1"></a> Quest&nbsp;1</a> </td><td>C3.</td><td>20</td><td>/&nbsp;22 </td><td> 2 </td><td> </td><td></td></tr>
  <tr><td>Formative quiz</td><td>B1.</td><td>9</td><td>/&nbsp;10 </td><td> 0 </td><td></td><td></td></tr>
  <tr><td>Lab report</td><td>B2.</td><td></td><td>/&nbsp;13 </td><td> 2 </td><td></td><td></td></tr>
</table>
<h2>Final Culminating Task</h2>
<table border="1"><tr><th>Task Name</th><th>Mark</th></tr></table>
</body></html>`

const EMPTY_REPORT_HTML = `<html><head><title>Student Reports</title></head><body>
<table border="1" cellpadding="3" cellspacing="0" width="100%">
  <tr><th>Assignment</th><th>Knowledge / Understanding</th><th>Thinking</th><th>Communication</th><th>Application</th><th>Other</th><th>Final</th></tr>
</table></body></html>`

const LOGIN_FAILED_HTML = `<html><head><title>YRDSB teachassist login</title></head><body>
<form method="post" action="index.php"><input name="username"><input name="password" type="password"></form></body></html>`

/* ------------------------------------------------------------- parsing */

test('reads every course row from the course list', () => {
  const courses = parseCourseList(LIST_HTML)
  assert.equal(courses.length, 4)

  const [math, english, chem, french] = courses
  assert.deepEqual(
    { id: math.id, code: math.code, name: math.name, block: math.block, room: math.room, start: math.start, end: math.end, mark: math.mark },
    { id: '123456', code: 'MCR3U1-01', name: 'Functions', block: 'P1', room: '204', start: '2026-09-03', end: '2027-01-31', mark: 87.4 },
  )

  assert.equal(english.mark, null)
  assert.match(english.markNote, /please see teacher/i)
  assert.equal(english.id, null)

  assert.equal(chem.midterm, 78)
  assert.equal(chem.final, 82)
  assert.equal(chem.mark, null)
  assert.equal(chem.markNote, '')

  assert.equal(french.dropped, true)
})

test('reads assignments, marks, weights and feedback from a course report', () => {
  const { assignments, weights } = parseCourseReport(REPORT_HTML)
  assert.deepEqual(assignments.map((a) => a.name), ['Unit 1 Test', 'Quiz 1', 'Quiz 1 (2)'])

  const [test1, quiz, quiz2] = assignments
  assert.equal(test1.feedback, 'Great work on the proofs.')
  assert.deepEqual(test1.marks, [
    { category: 'K', get: 18, total: 20, weight: 4 },
    { category: 'T', get: 8, total: 10, weight: 2 },
    { category: 'C', get: 4.5, total: 5, weight: 0 },
    { category: 'A', get: 9, total: 10, weight: 3 },
    { category: 'A', get: 7, total: 10, weight: 1 },
  ])

  // "no mark" is skipped; an unmarked item keeps its total with get = null.
  assert.deepEqual(quiz.marks, [{ category: 'T', get: null, total: 10, weight: 1 }])
  assert.equal(quiz.feedback, '')
  assert.deepEqual(quiz2.marks, [{ category: 'K', get: 5, total: 5, weight: 1 }])

  assert.deepEqual(weights, [
    { category: 'K', weight: 30, courseWeight: 21, achievement: 90 },
    { category: 'T', weight: 20, courseWeight: 14, achievement: 80 },
    { category: 'C', weight: 20, courseWeight: 14, achievement: 90 },
    { category: 'A', weight: 30, courseWeight: 21, achievement: 85 },
    { category: 'O', weight: 0, courseWeight: 0, achievement: null },
    { category: 'F', weight: null, courseWeight: 30, achievement: null },
  ])
})

test('decimal marks are read exactly, never rounded', () => {
  const html = LIST_HTML.replace('current mark =  87.4%', 'current mark = 92.35%')
  assert.equal(parseCourseList(html)[0].mark, 92.35)

  const report = REPORT_HTML.replace('18 / 20 = 90%', '17.5 / 20 = 87.5%')
  const marks = parseCourseReport(report).assignments[0].marks
  assert.deepEqual(marks[0], { category: 'K', get: 17.5, total: 20, weight: 4 })

  const weights = parseCourseReport(REPORT_HTML.replace('<td>90.0%</td>', '<td>91.25%</td>')).weights
  assert.equal(weights[0].achievement, 91.25)
})

test('reads newer TeachAssist courses marked by overall expectation', () => {
  const page = parseExpectationReport(OE_HTML)!
  assert.equal(page.format, 'expectations')
  assert.deepEqual(page.assignments.map((a) => a.name), ['Quest 1', 'Formative quiz', 'Lab report'])

  const [quest, quiz, lab] = page.assignments
  assert.equal(quest.feedback, 'Nice work')
  assert.deepEqual(quest.marks, [
    { category: 'O', get: 21.5, total: 24, weight: 2, expectation: 'C2' },
    { category: 'O', get: 20, total: 22, weight: 2, expectation: 'C3' },
  ])
  assert.equal(quiz.marks[0].weight, 0)                     // formative: shown, not counted
  assert.equal(lab.marks[0].get, null)                       // not marked yet

  assert.deepEqual(page.weights, [
    { category: 'O', weight: 100, courseWeight: 65, achievement: 87.4 },
    { category: 'F', weight: null, courseWeight: 35, achievement: null },
  ])
  // The classic parser falls through to the newer layout too.
  assert.equal(parseCourseReport(OE_HTML).format, 'expectations')
  assert.equal(parseExpectationReport(REPORT_HTML), null)
})

test('a row with no course name is named by its code, not "Block: P1 -"', () => {
  const html = LIST_HTML.replace('MCR3U1-01 : Functions&nbsp;&nbsp;<br>Block: P1 - rm. 204', 'SHAL1-01 : <br>Block: P1 - rm. ')
  const row = parseCourseList(html)[0]
  assert.equal(row.code, 'SHAL1-01')
  assert.equal(row.name, '')
  assert.equal(row.block, 'P1')
})

test('a page without the course table is reported as unreadable', () => {
  assert.throws(() => parseCourseList('<html><body>Maintenance</body></html>'), TeachAssistError)
})

/* ------------------------------------------------- full flow (mocked) */

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
})

type Call = { url: string; method: string; cookie: string | null; body: string | null }

function mockTeachAssist(opts: { password: string; reportHref?: string; newer?: boolean }) {
  const calls: Call[] = []
  globalThis.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input)
    const headers = new Headers(init.headers)
    calls.push({ url, method: init.method ?? 'GET', cookie: headers.get('cookie'), body: init.body ? String(init.body) : null })

    if (url === 'https://ta.yrdsb.ca/live/index.php' && init.method === 'POST') {
      const form = new URLSearchParams(String(init.body))
      if (form.get('password') !== opts.password) return new Response(LOGIN_FAILED_HTML, { status: 200 })
      return new Response(null, {
        status: 302,
        headers: [
          ['location', 'students/listReports.php?student_id=999'],
          ['set-cookie', 'session_token=abc123; path=/'],
          ['set-cookie', 'student_id=999; path=/'],
        ],
      })
    }
    if (url.startsWith('https://ta.yrdsb.ca/live/students/listReports.php')) {
      const html = opts.reportHref ? LIST_HTML.replace('viewReport.php?subject_id=123456&amp;student_id=999', opts.reportHref) : LIST_HTML
      return new Response(html, { status: 200, headers: { 'content-type': 'text/html; charset=UTF-8' } })
    }
    if (url.startsWith('https://ta.yrdsb.ca/live/students/viewReport.php')) {
      return new Response(opts.newer ? EMPTY_REPORT_HTML : REPORT_HTML, { status: 200 })
    }
    if (url.startsWith('https://ta.yrdsb.ca/live/students/viewReportOE.php')) {
      return new Response(OE_HTML, { status: 200 })
    }
    return new Response('not found', { status: 404 })
  }) as typeof fetch
  return calls
}

test('logs in, keeps the session cookies and loads each course report', async () => {
  const calls = mockTeachAssist({ password: 'correct horse' })
  const report = await getReport('340000000', 'correct horse')

  assert.equal(report.courses.length, 4)
  const math = report.courses[0]
  assert.equal(math.mark, 87.4)
  assert.equal(math.assignments?.length, 3)
  assert.equal(math.weights?.length, 6)
  assert.equal(report.courses[1].assignments, null) // no link, no report

  const [loginCall, listCall, reportCall] = calls
  assert.equal(loginCall.method, 'POST')
  assert.equal(new URLSearchParams(loginCall.body ?? '').get('username'), '340000000')
  assert.ok(!loginCall.url.includes('password'), 'password must not be in the URL')
  assert.equal(listCall.cookie, 'session_token=abc123; student_id=999')
  assert.equal(reportCall.url, 'https://ta.yrdsb.ca/live/students/viewReport.php?subject_id=123456&student_id=999')
  assert.equal(reportCall.cookie, 'session_token=abc123; student_id=999')

  // The password never comes back in the result.
  assert.ok(!JSON.stringify(report).includes('correct horse'))
})

test('newer courses: an empty report page falls back to viewReportOE.php with the same cookies', async () => {
  const calls = mockTeachAssist({ password: 'pw', newer: true })
  const report = await getReport('340000000', 'pw')
  const course = report.courses[0]
  assert.equal(course.format, 'expectations')
  assert.equal(course.assignments?.length, 3)

  const oe = calls.find((c) => c.url.includes('viewReportOE.php'))!
  assert.equal(oe.url, 'https://ta.yrdsb.ca/live/students/viewReportOE.php?subject_id=123456&student_id=999')
  assert.equal(oe.cookie, 'session_token=abc123; student_id=999')
})

test('a wrong password gives a clear 401', async () => {
  mockTeachAssist({ password: 'right' })
  await assert.rejects(getReport('340000000', 'wrong'), (err: unknown) => {
    assert.ok(err instanceof TeachAssistError)
    assert.equal(err.status, 401)
    assert.match(err.message, /incorrect/)
    return true
  })
})

test('never sends the session cookie to another site', async () => {
  const calls = mockTeachAssist({ password: 'pw', reportHref: 'https://evil.example/steal?subject_id=1' })
  const report = await getReport('340000000', 'pw')
  assert.ok(calls.every((c) => new URL(c.url).hostname === 'ta.yrdsb.ca'))
  assert.equal(report.courses[0].assignments, null)
})

// Run: npm test
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { autoPlacement, average, calculatedMark, courseGrade, currentSchoolYear, mergeSaved, schoolYears, categoryAverage, currentSemester, displayMark, formatMark, percent, isSpare, markHistory, ringMark, semesters, shortPercent, visibleCourses, type SemesterOverrides } from './teachassist.ts'
import type { CategoryWeight, Course, Mark } from '../server/types.ts'
import { newKey, seal, unseal } from './session.ts'

test('the mark ring keeps one decimal instead of rounding', () => {
  assert.equal(ringMark(87.4), '87.4')
  assert.equal(ringMark(87.45), '87.5')
  assert.equal(ringMark(90), '90.0')
  assert.equal(ringMark(99.96), '100.0')
})

test('assignment percentages keep decimals but drop a trailing .0', () => {
  assert.equal(shortPercent(87.5), '87.5%')
  assert.equal(shortPercent((17.5 / 20) * 100), '87.5%')
  assert.equal(shortPercent((2 / 3) * 100), '66.7%')
  assert.equal(shortPercent(90), '90%')
  assert.equal(shortPercent(89.96), '90%')
})

test('percent works with decimal points earned', () => {
  assert.equal(percent({ category: 'K', get: 17.5, total: 20, weight: 1 }), 87.5)
  assert.equal(percent({ category: 'K', get: null, total: 20, weight: 1 }), null)
})

test('average and the top bar keep decimals', () => {
  const course = (mark: number) => ({ mark, final: null, midterm: null, dropped: false }) as unknown as Course
  const avg = average([course(87.4), course(91.3)])
  assert.equal(formatMark(avg), '89.3%')
})

/* ---------------------------------------- marks worked out from assignments */

const physics = (marks: Mark[][], weights: CategoryWeight[], mark: number | null = 84) =>
  ({ dropped: false, mark, final: null, midterm: null,
     assignments: marks.map((m, i) => ({ name: `A${i}`, feedback: '', marks: m })), weights }) as unknown as Course

const W = (category: CategoryWeight['category'], weight: number | null, courseWeight: number | null = null): CategoryWeight =>
  ({ category, weight, courseWeight, achievement: 0 })

test('category averages are weighted, skip unmarked and "no weight" items, keep decimals', () => {
  const c = physics([
    [{ category: 'O', get: 17.5, total: 20, weight: 2 }],      // 87.5% ×2
    [{ category: 'O', get: 8, total: 10, weight: 1 }],         // 80%   ×1
    [{ category: 'O', get: 1, total: 10, weight: 0 }],         // no weight: ignored
    [{ category: 'O', get: null, total: 10, weight: 5 }],      // not marked: ignored
  ], [W('O', 100)])
  assert.equal(categoryAverage(c, 'O'), 85)
  assert.equal(categoryAverage(c, 'K'), null) // no marks: "—", not 0%
})

test('course mark uses category weights, leaves out empty categories, and keeps decimals', () => {
  // Like the Physics screenshot: only C (7.1%) and O (92.9%) count, K/T/A are empty.
  const c = physics([
    [{ category: 'O', get: 16.9, total: 20, weight: 1 }],      // 84.5%
    [{ category: 'C', get: 7.3, total: 10, weight: 1 }],       // 73%
  ], [W('K', 0), W('T', 0), W('C', 7.1), W('A', 0), W('O', 92.9), W('F', null, 30)])
  const mark = calculatedMark(c)!
  assert.ok(Math.abs(mark - (84.5 * 92.9 + 73 * 7.1) / 100) < 1e-9)
  assert.equal(mark.toFixed(1), '83.7')
  assert.equal(displayMark(c), mark) // the decimal mark wins over TeachAssist's whole number
})

test('the final counts for its share of the course once marked', () => {
  const c = physics([
    [{ category: 'K', get: 9, total: 10, weight: 1 }],         // term 90%
    [{ category: 'F', get: 70, total: 100, weight: 1 }],       // final 70%
  ], [W('K', 100), W('F', null, 30)])
  assert.ok(Math.abs(calculatedMark(c)! - 84) < 1e-9)
})

test('without a course report, TeachAssist\'s own mark is shown', () => {
  const c = { ...physics([], []), assignments: null, weights: null } as unknown as Course
  assert.equal(displayMark(c), 84)
})

test('newer courses use TeachAssist\'s term work and the final\'s share', () => {
  const c = { ...physics([[{ category: 'O', get: 9, total: 10, weight: 1, expectation: 'C2' }]],
    [{ category: 'O', weight: 100, courseWeight: 65, achievement: 87.4 }, W('F', null, 35)]), format: 'expectations' } as Course
  assert.equal(calculatedMark(c), 87.4)
  c.weights![0].achievement = null // no term-work line: worked out from the tasks
  assert.equal(calculatedMark(c), 90)
})

/* ------------------------------------------------ saved login (encryption) */

test('a saved login only reads back with the same device key, and is not stored as plain text', async () => {
  const key = await newKey()
  const session = { username: '340000000', password: 'correct horse', report: null }
  const sealed = await seal(key, session)

  assert.ok(!Buffer.from(sealed.data).toString('latin1').includes('correct horse'))
  assert.deepEqual(await unseal(key, sealed), session)
  await assert.rejects(unseal(await newKey(), sealed)) // another key can't open it
  await assert.rejects(crypto.subtle.exportKey('raw', key)) // the key itself can't be read out
})

/* ---------------------------------------------------------------- semesters */

test('courses are split into Semester 1 and Semester 2 by their dates', () => {
  const c = (code: string, start: string | null, end: string | null) => ({ code, start, end }) as unknown as Course
  const physics = c('SPH4U', '2026-09-03', '2027-01-30')
  const chem = c('SCH4U', '2027-02-02', '2027-06-25')
  const band = c('AMI4M', '2026-09-03', '2027-06-25')  // full year: both semesters
  const odd = c('XYZ', null, null)                      // no dates: newest semester
  const list = semesters([physics, chem, band, odd])

  assert.deepEqual(list.map((s) => s.label), ['Semester 1', 'Semester 2'])
  assert.deepEqual(list[0].courses.map((x) => x.code), ['SPH4U', 'AMI4M'])
  assert.deepEqual(list[1].courses.map((x) => x.code), ['SCH4U', 'AMI4M', 'XYZ'])

  assert.equal(currentSemester(list, new Date('2026-12-06'))?.label, 'Semester 1')
  assert.equal(currentSemester(list, new Date('2027-01-20'))?.label, 'Semester 1')
  assert.equal(currentSemester(list, new Date('2027-03-01'))?.label, 'Semester 2')
  assert.equal(currentSemester(list, new Date('2027-08-01'))?.label, 'Semester 2') // summer: newest
})

test('the school year is named when TeachAssist lists more than one', () => {
  const c = (start: string) => ({ code: start, start, end: null }) as unknown as Course
  const list = semesters([c('2025-09-04'), c('2026-09-03')])
  assert.deepEqual(list.map((s) => s.label), ['Semester 1 · 2025–26', 'Semester 1 · 2026–27'])
})

/* ------------------------------------------------------------ course filters */

test('spares and courses with no mark can be hidden', () => {
  const c = (code: string, name: string, mark: number | null) =>
    ({ code, name, mark, final: null, midterm: null, dropped: false, assignments: null, weights: null }) as unknown as Course
  const list = [c('SPH4U1-02', 'Physics', 84.3), c('ENG4U1-01', 'English', null), c('SPARE-01', '', null), c('ZZZ', 'Spare', null)]
  const names = (o: { hideUnmarked: boolean; showSpares: boolean }) => visibleCourses(list, o).map((x) => x.code)

  assert.deepEqual(names({ hideUnmarked: false, showSpares: true }), ['SPH4U1-02', 'ENG4U1-01', 'SPARE-01', 'ZZZ'])
  assert.deepEqual(names({ hideUnmarked: true, showSpares: true }), ['SPH4U1-02', 'SPARE-01', 'ZZZ'])
  assert.deepEqual(names({ hideUnmarked: false, showSpares: false }), ['SPH4U1-02', 'ENG4U1-01'])
  assert.deepEqual(names({ hideUnmarked: true, showSpares: false }), ['SPH4U1-02'])
  assert.equal(isSpare(c('SPANISH', 'Spanish', 80)), false)
})

test('your own semester choices win over the dates', () => {
  const c = (code: string, start: string | null, end: string | null) => ({ code, start, end }) as unknown as Course
  const physics = c('SPH4U', '2026-09-03', '2027-01-30')
  const chem = c('SCH4U', '2027-02-02', '2027-06-25')
  const band = c('AMI4M', '2026-09-03', '2027-06-25')
  const odd = c('XYZ', null, null)
  const all = [physics, chem, band, odd]
  const codes = (o: SemesterOverrides) => semesters(all, o).map((s) => `${s.label}: ${s.courses.map((x) => x.code).join(' ')}`)

  assert.equal(autoPlacement(physics), 'S1')
  assert.equal(autoPlacement(band), 'both')
  assert.equal(autoPlacement(odd), null)

  // Physics moved to Semester 2, the full-year course kept to Semester 1 only, the undated one put in Semester 1.
  assert.deepEqual(codes({ SPH4U: 'S2', AMI4M: 'S1', XYZ: 'S1' }), [
    'Semester 1: AMI4M XYZ',
    'Semester 2: SPH4U SCH4U',
  ])
  // Moving a course can create a semester that had no courses.
  assert.deepEqual(semesters([physics], { SPH4U: 'both' }).map((s) => s.label), ['Semester 1', 'Semester 2'])
})

/* ---------------------------------------------------------- mark over time */

test('mark history follows the course mark after each assignment', () => {
  const c = {
    dropped: false, mark: 84, final: null, midterm: null, format: 'categories',
    weights: [W('K', 50), W('T', 50), W('F', null, 30)],
    assignments: [
      { name: 'Quiz', feedback: '', marks: [{ category: 'K', get: 9, total: 10, weight: 1 }] },          // K 90 -> 90
      { name: 'Practice', feedback: '', marks: [{ category: 'K', get: 1, total: 10, weight: 0 }] },      // no weight: skipped
      { name: 'Test', feedback: '', marks: [{ category: 'T', get: 7, total: 10, weight: 1 }] },          // (90+70)/2 = 80
      { name: 'Unmarked', feedback: '', marks: [{ category: 'T', get: null, total: 10, weight: 1 }] },   // skipped
      { name: 'Lab', feedback: '', marks: [{ category: 'K', get: 7, total: 10, weight: 1 }] },           // K 80, T 70 -> 75
    ],
  } as unknown as Course
  const h = markHistory(c)
  assert.deepEqual(h.map((p) => p.name), ['Quiz', 'Test', 'Lab'])
  assert.deepEqual(h.map((p) => Math.round(p.mark * 10) / 10), [90, 80, 75])
  assert.deepEqual(h.map((p) => p.change && Math.round(p.change * 10) / 10), [null, -10, -5])

  // Newer courses: worked out from the tasks, not TeachAssist's fixed term figure.
  const oe = { ...c, format: 'expectations', weights: [{ category: 'O', weight: 100, courseWeight: 65, achievement: 99 }],
    assignments: [
      { name: 'A', feedback: '', marks: [{ category: 'O', get: 8, total: 10, weight: 1, expectation: 'C2' }] },
      { name: 'B', feedback: '', marks: [{ category: 'O', get: 10, total: 10, weight: 1, expectation: 'C3' }] },
    ] } as unknown as Course
  assert.deepEqual(markHistory(oe).map((p) => p.mark), [80, 90])
})

test('courses you hide are left out, whatever the other settings say', () => {
  const c = (code: string, mark: number | null) =>
    ({ code, name: code, mark, final: null, midterm: null, dropped: false, assignments: null, weights: null }) as unknown as Course
  const list = [c('SPH4U1-2', 84), c('LUNCH-3', null), c('SPARE-1', null)]
  const shown = visibleCourses(list, { hideUnmarked: false, showSpares: true, hiddenCourses: ['LUNCH-3', 'SPH4U1-2'] })
  assert.deepEqual(shown.map((x) => x.code), ['SPARE-1'])
  assert.equal(average(shown), null) // a hidden course no longer counts in the average
})

/* -------------------------------------------------------- grades and saved data */

test('grade comes from the course code, and each school year is labelled with your grade', () => {
  assert.equal(courseGrade('SPH4U1-2'), 12)
  assert.equal(courseGrade('ICS3U1-02'), 11)
  assert.equal(courseGrade('ENG1D1-01'), 9)
  assert.equal(courseGrade('LUNCH-3'), null)
  assert.equal(courseGrade('SHAL1-1'), null)

  const c = (code: string, start: string | null) => ({ code, start, end: null }) as unknown as Course
  const years = schoolYears([
    c('ICS3U1-2', '2025-09-04'), c('ENG3U1-1', '2025-09-04'),
    c('SPH4U1-2', '2026-09-03'), c('MHF4U1-5', '2026-09-03'), c('ICS3U1-9', '2027-02-02'), // one Grade 11 course in Grade 12
    c('LUNCH-3', null),
  ])
  assert.deepEqual(years.map((y) => y.label), ['Grade 11', 'Grade 12'])
  assert.deepEqual(years[1].courses.map((x) => x.code), ['SPH4U1-2', 'MHF4U1-5', 'ICS3U1-9', 'LUNCH-3'])
  assert.equal(currentSchoolYear(years, new Date('2026-12-06'))?.label, 'Grade 12')
  assert.equal(currentSchoolYear(years, new Date('2025-12-06'))?.label, 'Grade 11')

  // Only Grade 12 courses: a single "Grade 12".
  assert.deepEqual(schoolYears([c('SPH4U1-2', '2026-09-03'), c('LUNCH-3', '2026-09-03')]).map((y) => y.label), ['Grade 12'])
})

test('saved courses stay after TeachAssist stops listing them; listed ones are always fresh', () => {
  const c = (code: string, start: string, mark: number) => ({ code, start, end: null, mark }) as unknown as Course
  const saved = [c('ICS3U1-2', '2025-09-04', 88), c('SPH4U1-2', '2026-09-03', 80)]
  const fresh = [c('SPH4U1-2', '2026-09-03', 84.3), c('MHF4U1-5', '2026-09-03', 91)]
  const merged = mergeSaved(saved, fresh)
  assert.deepEqual(merged.map((x) => `${x.code} ${x.mark}`), ['ICS3U1-2 88', 'SPH4U1-2 84.3', 'MHF4U1-5 91'])
})

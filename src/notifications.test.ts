// Run: npm test
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { addNotices, diffReports, timeAgo } from './notifications.ts'
import type { Course, Report } from '../server/types.ts'

const course = (code: string, name: string, mark: number | null, assignments: [string, number | null, number][]): Course =>
  ({
    id: '1', code, name, block: 'P1', room: '', start: null, end: null, dropped: false,
    mark, midterm: null, final: null, markNote: '', weights: null,
    assignments: assignments.map(([n, get, total]) => ({ name: n, feedback: '', marks: [{ category: 'K', get, total, weight: 1 }] })),
  }) as Course
const report = (...courses: Course[]): Report => ({ fetchedAt: '', courses })
const now = new Date('2026-12-06T12:00:00Z')

test('a newly marked assignment and the course change become one notice', () => {
  const before = report(course('SPH4U1-2', 'Physics', 84, [['Quiz', 9, 10], ['Unit 2 Test', null, 20]]))
  const after = report(course('SPH4U1-2', 'Physics', 84.6, [['Quiz', 9, 10], ['Unit 2 Test', 17, 20]]))
  const [n, ...rest] = diffReports(before, after, [], now)
  assert.equal(rest.length, 0)
  assert.equal(n.title, 'New mark: Unit 2 Test')
  assert.equal(n.detail, 'Unit 2 Test 85% · course 84.0% → 84.6%')
  assert.ok(Math.abs(n.change! - 0.6) < 1e-9)
  assert.equal(n.read, false)
})

test('nothing new gives no notices; hidden and new courses are ignored', () => {
  const a = course('SPH4U1-2', 'Physics', 84, [['Quiz', 9, 10]])
  assert.deepEqual(diffReports(report(a), report(a), [], now), [])

  const changed = course('SPH4U1-2', 'Physics', 90, [['Quiz', 9, 10], ['Lab', 10, 10]])
  assert.deepEqual(diffReports(report(a), report(changed), ['SPH4U1-2'], now), [])
  assert.deepEqual(diffReports(report(), report(changed), [], now), [])
})

test('a mark change on its own, a first mark, and several new marks', () => {
  const quiz: [string, number, number][] = [['Quiz', 9, 10]]
  const [changed] = diffReports(report(course('A', 'Art', 80, quiz)), report(course('A', 'Art', 78.5, quiz)), [], now)
  assert.equal(changed.title, 'Your mark changed')
  assert.equal(changed.detail, 'course 80.0% → 78.5%')

  const [posted] = diffReports(report(course('B', '', null, [])), report(course('B', '', 91.25, [])), [], now)
  assert.equal(posted.title, 'Your mark is posted')
  assert.equal(posted.courseName, 'B')

  const many = course('C', 'Chem', 70, [['L1', 1, 2], ['L2', 2, 2], ['L3', 1, 4], ['L4', 3, 4]])
  const [n] = diffReports(report(course('C', 'Chem', 70, [])), report(many), [], now)
  assert.equal(n.title, '4 new marks')
  assert.equal(n.detail, 'L1 50% · L2 100% · L3 25% · +1 more · course 70.0%')
})

test('the list keeps the newest 50, and times read naturally', () => {
  const one = (i: number) => ({ id: String(i), at: '', courseCode: '', courseName: '', title: '', detail: '', change: null, read: false })
  const list = addNotices(Array.from({ length: 50 }, (_, i) => one(i)), [one(99)])
  assert.equal(list.length, 50)
  assert.equal(list[0].id, '99')

  assert.equal(timeAgo('2026-12-06T11:59:30Z', now), 'just now')
  assert.equal(timeAgo('2026-12-06T11:15:00Z', now), '45 min ago')
  assert.equal(timeAgo('2026-12-05T12:00:00Z', now), '1 day ago')
  assert.equal(timeAgo('2026-12-03T12:00:00Z', now), '3 days ago')
})

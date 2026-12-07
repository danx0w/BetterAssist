// Shared between the TeachAssist backend and the web app.

/** K = Knowledge/Understanding, T = Thinking, C = Communication,
 *  A = Application, O = Other, F = Final/Culminating */
export type CategoryKey = 'K' | 'T' | 'C' | 'A' | 'O' | 'F'

export const CATEGORY_NAMES: Record<CategoryKey, string> = {
  K: 'Knowledge',
  T: 'Thinking',
  C: 'Communication',
  A: 'Application',
  O: 'Other',
  F: 'Final',
}

export interface Mark {
  category: CategoryKey
  /** Points earned; null when the work hasn't been marked yet. */
  get: number | null
  total: number
  weight: number
  /** Newer TeachAssist courses mark each overall expectation (e.g. "C2") instead of K/T/C/A. */
  expectation?: string
}

export interface Assignment {
  name: string
  feedback: string
  marks: Mark[]
}

export interface CategoryWeight {
  category: CategoryKey
  /** Weighting of the category within the term work, in %. */
  weight: number | null
  /** Weighting within the whole course, in %. */
  courseWeight: number | null
  /** The student's average in this category, in %. */
  achievement: number | null
}

export interface Course {
  /** TeachAssist's subject_id, used to open the course report. */
  id: string | null
  code: string
  name: string
  block: string
  room: string
  start: string | null
  end: string | null
  dropped: boolean
  /** Current mark in %, or null when hidden / not available. */
  mark: number | null
  midterm: number | null
  final: number | null
  /** What TeachAssist shows when there's no number (e.g. "Please see teacher"). */
  markNote: string
  assignments: Assignment[] | null
  weights: CategoryWeight[] | null
  /** 'expectations' for newer TeachAssist courses (marks per overall expectation, not K/T/C/A). */
  format?: 'categories' | 'expectations'
  /** A saved copy: TeachAssist no longer lists this course (kept from an earlier visit). */
  archived?: boolean
}

export interface Report {
  fetchedAt: string
  courses: Course[]
}

export interface ApiError {
  error: string
}

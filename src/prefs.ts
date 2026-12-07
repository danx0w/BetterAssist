import { createContext, useContext, useEffect, useState } from 'react'
import type { Placement, SemesterOverrides } from './teachassist.ts'

/** How a mark is drawn: a ring (the default), a bar, or just the number. */
export type MarkStyle = 'ring' | 'bar' | 'number'

export interface Prefs {
  markStyle: MarkStyle
  /** Show the overall average (marks header and top bar). */
  showAverage: boolean
  /** Hide courses that have no mark yet (e.g. "Please see teacher"). */
  hideUnmarked: boolean
  /** Show spare periods in the course list. */
  showSpares: boolean
  /** Courses you moved to another semester, by course code. */
  semesterOf: SemesterOverrides
  /** Courses you hid (Edit semesters → Hide), by course code. */
  hiddenCourses: string[]
}

export const PREFS_KEY = 'ba-prefs'
const DEFAULTS: Prefs = { markStyle: 'ring', showAverage: true, hideUnmarked: false, showSpares: true, semesterOf: {}, hiddenCourses: [] }

const PLACEMENTS: Placement[] = ['S1', 'S2', 'both']

function cleanOverrides(v: unknown): SemesterOverrides {
  const out: SemesterOverrides = {}
  if (v && typeof v === 'object') {
    for (const [code, p] of Object.entries(v)) if (PLACEMENTS.includes(p as Placement)) out[code] = p as Placement
  }
  return out
}

function storedPrefs(): Prefs {
  try {
    const v = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as Partial<Prefs>
    return {
      markStyle: v.markStyle === 'bar' || v.markStyle === 'number' ? v.markStyle : 'ring',
      showAverage: v.showAverage !== false,
      hideUnmarked: v.hideUnmarked === true,
      showSpares: v.showSpares !== false,
      semesterOf: cleanOverrides(v.semesterOf),
      hiddenCourses: Array.isArray(v.hiddenCourses) ? v.hiddenCourses.filter((c): c is string => typeof c === 'string') : [],
    }
  } catch {
    return DEFAULTS
  }
}

/** Display preferences, saved on this device. */
export function usePrefsState() {
  const [prefs, setPrefs] = useState<Prefs>(storedPrefs)
  useEffect(() => {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs))
    } catch {
      // Private mode etc.: still works, just isn't remembered.
    }
  }, [prefs])
  const update = (patch: Partial<Prefs>) => setPrefs((p) => ({ ...DEFAULTS, ...p, ...patch }))
  // Defaults fill any setting added since these prefs were loaded.
  return { prefs: { ...DEFAULTS, ...prefs }, update }
}

export const PrefsContext = createContext<Prefs>(DEFAULTS)
export const usePrefs = () => useContext(PrefsContext)

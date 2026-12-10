export type PeriodMode = 'week' | 'month' | 'year' | 'custom'

export interface PeriodState {
  mode: PeriodMode
  anchorDate: string
  customStart: string
  customEnd: string
}

export interface PeriodRange {
  start: string
  end: string
  label: string
}

const ITALIAN_MONTHS_LONG = [
  'gennaio',
  'febbraio',
  'marzo',
  'aprile',
  'maggio',
  'giugno',
  'luglio',
  'agosto',
  'settembre',
  'ottobre',
  'novembre',
  'dicembre',
]

function capitalize(s: string): string {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s
}

function parseIsoParts(iso: string): [number, number, number] {
  const [y, m, d] = iso.split('-').map(Number)
  return [y, m, d]
}

function toIsoFromUtcDate(dt: Date): string {
  const y = dt.getUTCFullYear()
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0')
  const d = String(dt.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function addDaysIso(iso: string, deltaDays: number): string {
  const [y, m, d] = parseIsoParts(iso)
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays))
  return toIsoFromUtcDate(dt)
}

function daysInMonthUtc(year: number, month1Based: number): number {
  return new Date(Date.UTC(year, month1Based, 0)).getUTCDate()
}

export function createInitialPeriodState(todayIso: string): PeriodState {
  const [y, m] = parseIsoParts(todayIso)
  const mm = String(m).padStart(2, '0')
  return {
    mode: 'month',
    anchorDate: todayIso,
    customStart: `${y}-${mm}-01`,
    customEnd: todayIso,
  }
}

export function getPeriodRange(state: PeriodState): PeriodRange {
  if (state.mode === 'week') {
    const [y, m, d] = parseIsoParts(state.anchorDate)
    const dt = new Date(Date.UTC(y, m - 1, d))
    const dow = dt.getUTCDay() // 0=Dom, 1=Lun, ..., 6=Sab
    const diffToMonday = (dow + 6) % 7
    const start = addDaysIso(state.anchorDate, -diffToMonday)
    const end = addDaysIso(start, 6)
    return {
      start,
      end,
      label: formatRangeText(start, end, 'Settimana '),
    }
  }

  if (state.mode === 'month') {
    const [y, m] = parseIsoParts(state.anchorDate)
    const mm = String(m).padStart(2, '0')
    const lastDay = String(daysInMonthUtc(y, m)).padStart(2, '0')
    return {
      start: `${y}-${mm}-01`,
      end: `${y}-${mm}-${lastDay}`,
      label: `${capitalize(ITALIAN_MONTHS_LONG[m - 1] ?? '')} ${y}`,
    }
  }

  if (state.mode === 'year') {
    const [y] = parseIsoParts(state.anchorDate)
    return {
      start: `${y}-01-01`,
      end: `${y}-12-31`,
      label: `Anno ${y}`,
    }
  }

  const start =
    state.customStart <= state.customEnd ? state.customStart : state.customEnd
  const end =
    state.customStart <= state.customEnd ? state.customEnd : state.customStart
  return {
    start,
    end,
    label: formatRangeText(start, end, ''),
  }
}

function formatRangeText(start: string, end: string, prefix: string): string {
  const [sy, sm, sd] = parseIsoParts(start)
  const [ey, em, ed] = parseIsoParts(end)
  const sMonth = ITALIAN_MONTHS_LONG[sm - 1] ?? ''
  const eMonth = ITALIAN_MONTHS_LONG[em - 1] ?? ''

  if (start === end) {
    return `${prefix}${sd} ${sMonth} ${sy}`
  }
  if (sy === ey && sm === em) {
    return `${prefix}${sd}–${ed} ${sMonth} ${sy}`
  }
  if (sy === ey) {
    return `${prefix}${sd} ${sMonth} – ${ed} ${eMonth} ${sy}`
  }
  return `${prefix}${sd} ${sMonth} ${sy} – ${ed} ${eMonth} ${ey}`
}

export function shiftPeriod(
  state: PeriodState,
  direction: -1 | 1,
): PeriodState {
  if (state.mode === 'week') {
    return {
      ...state,
      anchorDate: addDaysIso(state.anchorDate, direction * 7),
    }
  }

  if (state.mode === 'month') {
    const [y, m] = parseIsoParts(state.anchorDate)
    const dt = new Date(Date.UTC(y, m - 1 + direction, 1))
    return {
      ...state,
      anchorDate: toIsoFromUtcDate(dt),
    }
  }

  if (state.mode === 'year') {
    const [y, m, d] = parseIsoParts(state.anchorDate)
    const targetYear = y + direction
    const maxDay = daysInMonthUtc(targetYear, m)
    const clampedDay = String(Math.min(d, maxDay)).padStart(2, '0')
    const mm = String(m).padStart(2, '0')
    return {
      ...state,
      anchorDate: `${targetYear}-${mm}-${clampedDay}`,
    }
  }

  const [sy, sm, sd] = parseIsoParts(state.customStart)
  const [ey, em, ed] = parseIsoParts(state.customEnd)
  const startMs = Date.UTC(sy, sm - 1, sd)
  const endMs = Date.UTC(ey, em - 1, ed)
  const spanDays = Math.abs(Math.round((endMs - startMs) / 86400000)) + 1
  const delta = spanDays * direction
  return {
    ...state,
    customStart: addDaysIso(state.customStart, delta),
    customEnd: addDaysIso(state.customEnd, delta),
  }
}

// Date maths works on YYYY-MM-DD strings via UTC Dates, so there are no
// timezone or DST shifts. Only todayLocal reads the local clock.

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

const pad = (n: number) => String(n).padStart(2, '0')

export function parseDate(s: string): Date {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d))
}

export function toDateString(d: Date): string {
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
}

/** The date n days after the given YYYY-MM-DD. */
export function addDays(date: string, n: number): string {
  const d = parseDate(date)
  d.setUTCDate(d.getUTCDate() + n)
  return toDateString(d)
}

/** Whole days from a to b (b - a). */
export function daysBetween(a: string, b: string): number {
  return Math.round((parseDate(b).getTime() - parseDate(a).getTime()) / 86_400_000)
}

export function todayLocal(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

/** Local YYYY-MM-DD of an ISO timestamp. */
export function localDateOf(iso: string): string {
  return todayLocal(new Date(iso))
}

export function overdueLabel(due: string, today: string): string {
  const n = daysBetween(due, today)
  return n === 1 ? 'Yesterday' : `${n} days late`
}

/** The coming Saturday by the calendar; on a Saturday, a week on. */
export function nextSaturday(today: string): { date: string; label: 'Saturday' | 'Next Saturday' } {
  const dow = parseDate(today).getUTCDay()
  const ahead = dow === 6 ? 7 : 6 - dow
  const d = parseDate(today)
  d.setUTCDate(d.getUTCDate() + ahead)
  return { date: toDateString(d), label: dow === 6 ? 'Next Saturday' : 'Saturday' }
}

export function isOverdue(due: string | null, today: string): boolean {
  return due !== null && due < today
}

export function formatDue(due: string, today: string): string {
  const diff = daysBetween(today, due)
  if (diff === 0) return 'Today'
  if (diff === 1) return 'Tomorrow'
  const d = parseDate(due)
  const weekday = WEEKDAYS[d.getUTCDay()].slice(0, 3)
  if (diff >= 2 && diff <= 6) return weekday
  return `${weekday} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()].slice(0, 3)}`
}

export function greeting(now: Date): { hello: string; date: string } {
  const h = now.getHours()
  const hello = h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
  return { hello, date: `${WEEKDAYS[now.getDay()]} ${now.getDate()} ${MONTHS[now.getMonth()]}` }
}

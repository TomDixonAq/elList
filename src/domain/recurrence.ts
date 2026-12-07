import { v5 as uuidv5 } from 'uuid'
import { daysBetween, parseDate, toDateString } from './dates'
import type { Repeat } from './types'

const NEXT_NS = '6ba7b811-9dad-11d1-80b4-00c04fd430c8'

const DAY_STEPS: Partial<Record<Repeat, number>> = { daily: 1, weekly: 7, fortnightly: 14 }
const MONTH_STEPS: Partial<Record<Repeat, number>> = { monthly: 1, yearly: 12 }

/** Adds months to a date, clamping to the end of the target month. */
function addMonths(due: string, months: number): string {
  const d = parseDate(due)
  const total = d.getUTCFullYear() * 12 + d.getUTCMonth() + months
  const year = Math.floor(total / 12)
  const month = total % 12
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  return toDateString(new Date(Date.UTC(year, month, Math.min(d.getUTCDate(), lastDay))))
}

/** Mirrors SQL next_due_date: smallest n >= 1 with the result on or after today. */
export function nextDueDate(due: string, repeat: Repeat, today: string): string {
  const days = DAY_STEPS[repeat]
  if (days !== undefined) {
    const n = Math.max(1, Math.ceil(daysBetween(due, today) / days))
    const d = parseDate(due)
    d.setUTCDate(d.getUTCDate() + n * days)
    return toDateString(d)
  }
  const months = MONTH_STEPS[repeat]
  if (months === undefined) throw new Error(`invalid repeat: ${String(repeat)}`)
  for (let n = 1; ; n++) {
    const result = addMonths(due, n * months)
    if (result >= today) return result
  }
}

export function nextOccurrenceId(itemId: string): string {
  return uuidv5(`${itemId}:next`, NEXT_NS)
}

import { describe, expect, it } from 'vitest'
import { formatDue, greeting, isOverdue, localDateOf, nextSaturday, overdueLabel, todayLocal } from '../../src/domain/dates'

const T = '2026-12-07' // a Monday

describe('formatDue', () => {
  it('Today and Tomorrow', () => {
    expect(formatDue('2026-12-07', T)).toBe('Today')
    expect(formatDue('2026-12-08', T)).toBe('Tomorrow')
  })
  it('short weekday for 2 to 6 days ahead', () => {
    expect(formatDue('2026-12-09', T)).toBe('Wed')
    expect(formatDue('2026-12-11', T)).toBe('Fri')
    expect(formatDue('2026-12-13', T)).toBe('Sun')
  })
  it('full form from 7 days ahead and for overdue', () => {
    expect(formatDue('2026-12-14', T)).toBe('Mon 14 Dec')
    expect(formatDue('2026-12-25', T)).toBe('Fri 25 Dec')
    expect(formatDue('2026-12-05', T)).toBe('Sat 5 Dec')
    expect(formatDue('2026-12-06', T)).toBe('Sun 6 Dec')
  })
  it('works across month and year boundaries', () => {
    expect(formatDue('2027-01-01', '2026-12-31')).toBe('Tomorrow')
    expect(formatDue('2027-01-02', '2026-12-31')).toBe('Sat')
  })
})

describe('isOverdue', () => {
  it('is true only for dates before today', () => {
    expect(isOverdue('2026-12-05', T)).toBe(true)
    expect(isOverdue('2026-12-07', T)).toBe(false)
    expect(isOverdue('2026-12-08', T)).toBe(false)
    expect(isOverdue(null, T)).toBe(false)
  })
})

describe('greeting', () => {
  it('morning, afternoon, evening', () => {
    expect(greeting(new Date(2026, 11, 7, 9))).toEqual({ hello: 'Good morning', date: 'Monday 7 December' })
    expect(greeting(new Date(2026, 11, 7, 11, 59)).hello).toBe('Good morning')
    expect(greeting(new Date(2026, 11, 7, 12)).hello).toBe('Good afternoon')
    expect(greeting(new Date(2026, 11, 7, 17, 59)).hello).toBe('Good afternoon')
    expect(greeting(new Date(2026, 11, 7, 18)).hello).toBe('Good evening')
  })
})

describe('todayLocal', () => {
  it('uses the local calendar date, zero padded', () => {
    expect(todayLocal(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05')
    expect(todayLocal(new Date(2026, 11, 7, 0, 1))).toBe('2026-12-07')
  })
})

describe('overdueLabel', () => {
  it('says Yesterday for one day and n days late otherwise', () => {
    expect(overdueLabel('2026-12-08', '2026-12-09')).toBe('Yesterday')
    expect(overdueLabel('2026-12-06', '2026-12-09')).toBe('3 days late')
  })
})

describe('nextSaturday', () => {
  it('is the coming Saturday, or Next Saturday on a Saturday', () => {
    expect(nextSaturday('2026-12-09')).toEqual({ date: '2026-12-12', label: 'Saturday' })
    expect(nextSaturday('2026-12-12')).toEqual({ date: '2026-12-19', label: 'Next Saturday' })
    expect(nextSaturday('2026-12-13').date).toBe('2026-12-19')
  })
})

describe('localDateOf', () => {
  it('returns the local calendar date of a timestamp', () => {
    expect(localDateOf(new Date(2026, 11, 9, 23, 30).toISOString())).toBe('2026-12-09')
  })
})

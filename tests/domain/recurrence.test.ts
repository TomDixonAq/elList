import { describe, expect, it } from 'vitest'
import cases from '../fixtures/recurrence-cases.json'
import type { Repeat } from '../../src/domain/types'
import { nextDueDate, nextOccurrenceId } from '../../src/domain/recurrence'

const ID = '20000000-0000-4000-8000-000000000001'

describe('nextDueDate (same fixture as SQL)', () => {
  it.each(cases)('nextDueDate $due $repeat today=$today', (c) => {
    expect(nextDueDate(c.due, c.repeat as Repeat, c.today)).toBe(c.expected)
  })
})

describe('nextOccurrenceId', () => {
  it('is deterministic', () => expect(nextOccurrenceId(ID)).toBe(nextOccurrenceId(ID)))
  it('differs per item', () => expect(nextOccurrenceId(ID)).not.toBe(nextOccurrenceId(ID.replace(/1$/, '2'))))
  it('matches the SQL uuid_generate_v5 value', () => expect(nextOccurrenceId(ID)).toBe('638bfdef-4ca9-53ac-b6c6-bfc8c2a60903'))
})

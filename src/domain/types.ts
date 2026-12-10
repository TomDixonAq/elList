export type Repeat = 'daily' | 'weekly' | 'fortnightly' | 'monthly' | 'yearly'
export type RepeatAssign = 'same' | 'anyone'

export interface Profile {
  id: string
  display_name: string | null
}

export interface List {
  id: string
  name: string
  owner_id: string | null
  is_household: boolean
  is_shared: boolean
  updated_at: string
  deleted_at: string | null
}

export interface Item {
  id: string
  list_id: string
  text: string
  assignee_id: string | null
  due_date: string | null // YYYY-MM-DD
  repeat: Repeat | null
  repeat_assign: RepeatAssign
  note: string | null
  /** Groups the item on its list. Absent on rows saved before tags existed. */
  tag?: string | null
  completed_at: string | null
  completed_by: string | null
  created_by: string
  created_at: string
  updated_at: string
  deleted_at: string | null
  /** Per-field last-write clocks, stored by the sync engine. Selectors ignore it. */
  field_clock?: Record<string, string>
}

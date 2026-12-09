import type { ReactNode } from 'react'

type Option<T extends string> = { value: T; label: ReactNode }

/** Pill buttons, one of which can be selected. With `clearable`, tapping the selected one clears it. */
export function ChipGroup<T extends string>({
  label,
  options,
  value,
  onChange,
  clearable,
}: {
  label: string
  options: Option<T>[]
  value: T | null
  onChange(v: T | null): void
  clearable?: boolean
}) {
  return (
    <div className="chips" role="group" aria-label={label}>
      {options.map((o) => {
        const selected = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            className="chip"
            aria-pressed={selected}
            onClick={() => onChange(selected && clearable ? null : o.value)}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

/** A segmented control: exactly one option selected. */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: Option<T>[]
  value: T
  onChange(v: T): void
}) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          className="segment"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

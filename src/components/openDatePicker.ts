/** Opens the phone's date picker through a visually hidden date input (falls back to focusing it). */
export function openDatePicker(input: HTMLInputElement | null): void {
  if (!input) return
  try {
    if (typeof input.showPicker === 'function') input.showPicker()
    else input.focus()
  } catch {
    input.focus()
  }
}

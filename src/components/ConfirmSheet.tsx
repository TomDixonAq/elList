import { Sheet } from './Sheet'

/** A local confirmation overlay. Not tracked in history: back closes the sheet beneath it. */
export function ConfirmSheet({
  title,
  body,
  confirmLabel,
  onConfirm,
  onCancel,
}: {
  title: string
  body: string
  confirmLabel: string
  onConfirm(): void
  onCancel(): void
}) {
  return (
    <Sheet label={title} onClose={onCancel}>
      <h2 className="msheet-title">{title}</h2>
      <p className="msheet-body">{body}</p>
      <div className="msheet-actions">
        <button type="button" className="btn danger" onClick={onConfirm}>
          {confirmLabel}
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </Sheet>
  )
}

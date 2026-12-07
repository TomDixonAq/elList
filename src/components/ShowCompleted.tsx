export function ShowCompleted({ count, expanded, onToggle }: { count: number; expanded: boolean; onToggle: () => void }) {
  return (
    <button type="button" className="more" aria-expanded={expanded} onClick={onToggle}>
      {expanded ? 'Hide completed' : `Show completed (${count})`}
    </button>
  )
}

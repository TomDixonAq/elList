export function Fab({ onClick, expanded }: { onClick: () => void; expanded?: boolean }) {
  return (
    <button type="button" className="fab" aria-label="Add" aria-haspopup="menu" aria-expanded={expanded} onClick={onClick}>
      +
    </button>
  )
}

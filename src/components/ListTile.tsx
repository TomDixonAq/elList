import type { List } from '../domain/types'

export function ListTile({ list, count, onOpen }: { list: List; count: number; onOpen?: (list: List) => void }) {
  return (
    <li>
      <button type="button" className="tile" onClick={() => onOpen?.(list)}>
        {list.name}
        <span className="sub">
          {count} {count === 1 ? 'item' : 'items'} ·{' '}
          {list.is_shared || list.is_household ? (
            'shared'
          ) : (
            <>
              <span className="lock" aria-hidden="true">🔒</span> private
            </>
          )}
        </span>
      </button>
    </li>
  )
}

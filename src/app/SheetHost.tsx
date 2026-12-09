import { useSheets } from './sheets'
import { ItemSheet } from '../components/ItemSheet'
import { YouSheet } from '../components/YouSheet'

/** Renders whichever sheet the history state names. `add` and `newList` arrive with Tasks 8 and 7. */
export function SheetHost() {
  const { current, close } = useSheets()
  if (!current) return null
  switch (current.sheet) {
    case 'item':
      return <ItemSheet itemId={current.id} onClose={close} />
    case 'you':
      return <YouSheet onClose={close} />
    default:
      return null
  }
}

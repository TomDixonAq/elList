import { useSheets } from './sheets'
import { ItemSheet } from '../components/ItemSheet'
import { YouSheet } from '../components/YouSheet'
import { NewListSheet } from '../components/NewListSheet'

/** Renders whichever sheet the history state names. `add` arrives with Task 8. */
export function SheetHost() {
  const { current, close } = useSheets()
  if (!current) return null
  switch (current.sheet) {
    case 'item':
      return <ItemSheet itemId={current.id} onClose={close} />
    case 'you':
      return <YouSheet onClose={close} />
    case 'newList':
      return <NewListSheet onClose={close} />
    default:
      return null
  }
}

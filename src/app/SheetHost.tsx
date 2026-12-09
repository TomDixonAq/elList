import { useRef } from 'react'
import { useLocation } from 'react-router-dom'
import { useSheets } from './sheets'
import { ItemSheet } from '../components/ItemSheet'
import { YouSheet } from '../components/YouSheet'
import { NewListSheet } from '../components/NewListSheet'
import { AddSheet } from '../components/AddSheet'

/** Renders whichever sheet the history state names. */
export function SheetHost() {
  const { current, close } = useSheets()
  const { key } = useLocation()
  // A sheet named by the first location seen came from a reload, which never reopens it.
  const firstKey = useRef(key)
  if (!current || key === firstKey.current) return null
  switch (current.sheet) {
    case 'add':
      return <AddSheet onClose={close} />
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

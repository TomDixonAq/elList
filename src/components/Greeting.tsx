import { greeting } from '../domain/dates'

export function Greeting({ now = new Date() }: { now?: Date }) {
  const { hello, date } = greeting(now)
  return (
    <header>
      <p className="hello">{date}</p>
      <div className="title">{hello}</div>
    </header>
  )
}

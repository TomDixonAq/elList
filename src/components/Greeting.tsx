import { greeting } from '../domain/dates'

export function Greeting({ name, now = new Date() }: { name: string; now?: Date }) {
  const { hello, date } = greeting(now)
  return (
    <div className="greeting">
      <p className="hello">{date}</p>
      <h1 className="title">{name ? `${hello}, ${name}` : hello}</h1>
    </div>
  )
}

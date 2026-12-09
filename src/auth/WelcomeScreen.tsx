import type { ReactNode } from 'react'
import { Leaves } from '../theme/Leaves'

/** The themed layout for everything shown before Home: sign-in, naming
 *  yourself, loading and the profile error. */
export function WelcomeScreen({ tagline, children }: { tagline?: string; children: ReactNode }) {
  return (
    <main className="welcome">
      <Leaves />
      <svg className="welcome-mark" aria-hidden="true" focusable="false">
        <use href="#oak" />
      </svg>
      <h1>elList</h1>
      {tagline && <p className="tagline">{tagline}</p>}
      {children}
    </main>
  )
}

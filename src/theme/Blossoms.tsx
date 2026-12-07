const PETAL = 'M0 -6 C -14 -22 -12 -44 0 -46 C 12 -44 14 -22 0 -6Z'

/** Decorative cherry blossoms and stray petals. Purely visual. */
export function Blossoms() {
  return (
    <>
      <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true" focusable="false">
        <defs>
          <symbol id="blossom" viewBox="-50 -50 100 100">
            <g>
              {[0, 72, 144, 216, 288].map((r) => (
                <path key={r} d={PETAL} transform={`rotate(${r})`} />
              ))}
            </g>
            <circle r="7" fill="#f6d36b" />
          </symbol>
          <symbol id="petal" viewBox="-10 -10 20 20">
            <path d="M0 -9 C -7 -4 -6 6 0 9 C 6 6 7 -4 0 -9Z" />
          </symbol>
        </defs>
      </svg>
      <svg className="deco" aria-hidden="true" focusable="false"
        style={{ right: -30, top: -26, width: 130, height: 130, fill: 'var(--petal)', opacity: 0.9 }}>
        <use href="#blossom" />
      </svg>
      <svg className="deco" aria-hidden="true" focusable="false"
        style={{ right: 70, top: 30, width: 46, height: 46, fill: 'var(--petal2)', opacity: 0.8 }}>
        <use href="#blossom" />
      </svg>
      <svg className="deco" aria-hidden="true" focusable="false"
        style={{ left: 30, top: 250, width: 12, height: 12, fill: 'var(--petal)', transform: 'rotate(30deg)' }}>
        <use href="#petal" />
      </svg>
      <svg className="deco" aria-hidden="true" focusable="false"
        style={{ right: 24, top: 340, width: 10, height: 10, fill: 'var(--petal2)', transform: 'rotate(-40deg)' }}>
        <use href="#petal" />
      </svg>
    </>
  )
}

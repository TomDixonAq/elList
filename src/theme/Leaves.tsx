/** An oak leaf, stem down, in a -50..50 box. Shared with public/icon.svg. */
export const OAK =
  'M0 32 C-6 32 -10 27 -8 21 C-16 23 -22 17 -18 11 C-26 11 -30 3 -24 -3 C-30 -8 -28 -18 -20 -18 ' +
  'C-24 -26 -18 -34 -10 -30 C-10 -40 -4 -46 0 -46 C4 -46 10 -40 10 -30 C18 -34 24 -26 20 -18 ' +
  'C28 -18 30 -8 24 -3 C30 3 26 11 18 11 C22 17 16 23 8 21 C10 27 6 32 0 32Z'
const STEM = 'M-1.6 28 L1.6 28 L1.2 46 L-1.2 46Z'

/** Decorative autumn leaves and a couple of falling ones. Purely visual. */
export function Leaves() {
  return (
    <>
      <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true" focusable="false">
        <defs>
          <symbol id="oak" viewBox="-50 -50 100 100">
            <path d={OAK} />
            <path d={STEM} />
            <path d="M0 30 L0 -38" stroke="rgba(0,0,0,0.18)" strokeWidth="2" fill="none" />
          </symbol>
          <symbol id="leaflet" viewBox="-10 -10 20 20">
            <path d="M0 -9 C -7 -4 -6 6 0 9 C 6 6 7 -4 0 -9Z" />
          </symbol>
        </defs>
      </svg>
      <svg className="deco" aria-hidden="true" focusable="false"
        style={{ right: -26, top: -22, width: 124, height: 124, fill: 'var(--leaf)', opacity: 0.9, transform: 'rotate(-150deg)' }}>
        <use href="#oak" />
      </svg>
      <svg className="deco" aria-hidden="true" focusable="false"
        style={{ right: 72, top: 26, width: 48, height: 48, fill: 'var(--leaf2)', opacity: 0.85, transform: 'rotate(160deg)' }}>
        <use href="#oak" />
      </svg>
      <svg className="deco" aria-hidden="true" focusable="false"
        style={{ right: 150, top: 22, width: 13, height: 13, fill: 'var(--leaf2)', transform: 'rotate(30deg)' }}>
        <use href="#leaflet" />
      </svg>
      <svg className="deco" aria-hidden="true" focusable="false"
        style={{ right: 16, top: 112, width: 11, height: 11, fill: 'var(--leaf)', transform: 'rotate(-40deg)' }}>
        <use href="#leaflet" />
      </svg>
    </>
  )
}

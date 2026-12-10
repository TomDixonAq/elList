import { describe, expect, it } from 'vitest'

// Vitest empties CSS imports (even ?raw), so read the file itself. Tests run from the repo root.
const fs = (await import(/* @vite-ignore */ `node:${'fs'}`)) as { readFileSync(path: string, enc: 'utf8'): string }
const css = fs.readFileSync('src/theme/theme.css', 'utf8').replace(/\r\n/g, '\n')

/** The declarations of the first rule that starts a line with exactly `selector {`. */
function rule(selector: string, within = css): string {
  const lines = within.split('\n')
  const i = lines.findIndex((l) => l.trimStart().startsWith(`${selector} {`))
  expect(i, selector).toBeGreaterThan(-1)
  const rest = lines.slice(i).join('\n')
  const open = rest.indexOf('{')
  return rest.slice(open + 1, rest.indexOf('}', open))
}



function vars(decls: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const m of decls.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out[m[1]] = m[2].trim()
  return out
}
const light = vars(rule(':root'))
// Dark is chosen by the data-theme attribute (set from the You sheet or the phone), not a media query.
const dark = { ...light, ...vars(rule(':root[data-theme="dark"]')) }

function resolve(name: string, scope: Record<string, string>): string {
  let v = scope[name]
  for (let i = 0; i < 10 && v?.startsWith('var('); i++) v = scope[v.slice(4, -1).trim()]
  return v
}

function luminance(hex: string): number {
  const n = hex.replace('#', '').slice(0, 6)
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(n.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

describe('theme', () => {
  it('dark colours come only from the data-theme attribute, so Light can override a dark phone', () => {
    expect(css).not.toContain('prefers-color-scheme')
    expect(rule(':root[data-theme="dark"]')).toMatch(/color-scheme:\s*dark/)
  })

  it('cards have an 18 px radius', () => {
    expect(rule('.card')).toMatch(/border-radius:\s*18px/)
  })

  it('the greeting keeps clear of the leaves beside the initial button', () => {
    expect(rule('.greeting')).toMatch(/padding-right:\s*\d+px/)
  })

  it('the selected Me | Everyone segment uses the thumb colours', () => {
    const selected = rule('.segment[aria-checked="true"]')
    expect(selected).toMatch(/background:\s*var\(--thumb\)/)
    expect(selected).toMatch(/color:\s*var\(--thumb-ink\)/)
  })

  it('light: the thumb is the card colour, as before', () => {
    expect(resolve('--thumb', light)).toBe('#FFFFFF')
    expect(resolve('--thumb-ink', light)).toBe(light['--ink'])
  })

  it('dark: the thumb stands out from the track (3:1) and its text is readable (4.5:1)', () => {
    const thumb = resolve('--thumb', dark)
    expect(contrast(thumb, resolve('--track', dark))).toBeGreaterThanOrEqual(3)
    expect(contrast(resolve('--thumb-ink', dark), thumb)).toBeGreaterThanOrEqual(4.5)
  })

  it('sheets sit above the on-screen keyboard', () => {
    expect(rule('.msheet-backdrop')).toMatch(/bottom:\s*var\(--kb,\s*0px\)/)
    expect(rule('.msheet')).not.toMatch(/max-height:\s*92vh/)
  })

  it('with the keyboard up, sheets and the add bar drop the home-indicator gap', () => {
    expect(css).toMatch(/:root\[data-kb\] \.msheet \{[^}]*padding-bottom:\s*16px/)
    expect(css).toMatch(/:root\[data-kb\] \.addbar \{[^}]*padding-bottom:\s*8px/)
  })

  it('the backdrop dims the screen clearly and fades in', () => {
    const backdrop = rule('.msheet-backdrop')
    expect(backdrop).toMatch(/background:\s*var\(--scrim\)/)
    expect(backdrop).toMatch(/animation:\s*msheet-fade/)
    const alpha = (v: string) => Number(v.match(/rgba\([^)]*,\s*([\d.]+)\)/)![1])
    expect(alpha(light['--scrim'])).toBeGreaterThanOrEqual(0.55)
    expect(alpha(dark['--scrim'])).toBeGreaterThanOrEqual(0.6)
  })

  it('strip tiles keep a fixed width and long names stop at two lines', () => {
    expect(rule('.strip-tile')).toMatch(/width:\s*132px/)
    expect(rule('.strip > li')).toMatch(/flex:\s*none/)
    expect(rule('.strip-name')).toMatch(/-webkit-line-clamp:\s*2/)
    expect(rule('.strip-name')).toMatch(/overflow-wrap:\s*anywhere/)
    // A long partner name in "<Name>'s · 2 open" wraps inside the tile too.
    expect(rule('.strip-sub')).toMatch(/overflow-wrap:\s*anywhere/)
    expect(rule('.strip-sub')).toMatch(/-webkit-line-clamp:\s*2/)
    expect(rule('.strip')).toMatch(/overflow-x:\s*auto/)
  })

  it('a row scrolled into view on a list stops above the add bar, and a new one flashes', () => {
    expect(rule('.list-screen .trow')).toMatch(/scroll-margin-bottom:\s*calc\(88px \+ env\(safe-area-inset-bottom\) \+ var\(--kb, 0px\)\)/)
    expect(rule('.trow.just-added')).toMatch(/animation:\s*just-added/)
    expect(css).toMatch(/@keyframes just-added/)
  })

  it('the Today note keeps room for two lines, so Me and Everyone are the same height', () => {
    expect(rule('.today-note')).toMatch(/line-height:\s*18px/)
    expect(rule('.today-note')).toMatch(/min-height:\s*36px/)
  })
})

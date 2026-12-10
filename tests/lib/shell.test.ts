import { describe, expect, it } from 'vitest'
import html from '../../index.html?raw'
import config from '../../vite.config.ts?raw'

describe('app shell', () => {
  it('on Android the page shrinks above the keyboard, so sheets and the add bar stay visible', () => {
    expect(html).toMatch(/<meta name="viewport" content="[^"]*interactive-widget=resizes-content/)
  })

  it('index.html has one theme-color tag, which the app keeps in step with the colours', () => {
    const tags = html.match(/<meta name="theme-color"[^>]*>/g) ?? []
    expect(tags).toEqual(['<meta name="theme-color" content="#FBF5EF" />'])
  })

  describe('the colours are set before the page first draws, so it never flashes the wrong way', () => {
    const script = html.match(/<head>[\s\S]*?<script>([\s\S]*?)<\/script>[\s\S]*?<\/head>/)?.[1] ?? ''

    function run(saved: string | null, phoneDark: boolean): string | undefined {
      delete document.documentElement.dataset.theme
      const storage = { getItem: (k: string) => (k === 'ellist.theme' ? saved : null) }
      const matchMedia = (q: string) => ({ matches: q === '(prefers-color-scheme: dark)' && phoneDark })
      new Function('localStorage', 'matchMedia', 'document', script)(storage, matchMedia, document)
      return document.documentElement.dataset.theme
    }

    it('is an inline script in the head', () => {
      expect(script).toContain('ellist.theme')
    })

    it('Match phone, or nothing saved, follows the phone', () => {
      expect(run(null, true)).toBe('dark')
      expect(run(null, false)).toBe('light')
      expect(run('system', true)).toBe('dark')
    })

    it('Light or Dark wins over the phone', () => {
      expect(run('light', true)).toBe('light')
      expect(run('dark', false)).toBe('dark')
    })

    it('a page that cannot read storage still draws', () => {
      delete document.documentElement.dataset.theme
      const storage = { getItem: () => { throw new Error('blocked') } }
      expect(() => new Function('localStorage', 'matchMedia', 'document', script)(storage, () => ({ matches: true }), document)).not.toThrow()
    })
  })

  it('the service worker precaches woff2', () => {
    expect(config.match(/globPatterns:\s*\[([^\]]*)\]/)?.[1]).toContain('woff2')
  })
})

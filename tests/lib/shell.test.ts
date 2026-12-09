import { describe, expect, it } from 'vitest'
import html from '../../index.html?raw'
import config from '../../vite.config.ts?raw'

describe('app shell', () => {
  it('on Android the page shrinks above the keyboard, so sheets and the add bar stay visible', () => {
    expect(html).toMatch(/<meta name="viewport" content="[^"]*interactive-widget=resizes-content/)
  })

  it('index.html has light and dark theme-color tags', () => {
    const tags = html.match(/<meta name="theme-color"[^>]*>/g) ?? []
    expect(tags).toHaveLength(2)
    expect(tags.some((t) => t.includes('media="(prefers-color-scheme: light)"') && t.includes('content="#FBF5EF"'))).toBe(true)
    expect(tags.some((t) => t.includes('media="(prefers-color-scheme: dark)"') && t.includes('content="#1C1114"'))).toBe(true)
  })

  it('the service worker precaches woff2', () => {
    expect(config.match(/globPatterns:\s*\[([^\]]*)\]/)?.[1]).toContain('woff2')
  })
})

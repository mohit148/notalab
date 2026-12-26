import { readdirSync } from 'node:fs'
import { expect, test } from 'vitest'

// Windows and macOS ignore letter case in file names, and imports omit the extension:
// feedback.ts beside Feedback.tsx loads the wrong module there, though Linux is fine.
test('no two source files differ only by case or extension', () => {
  const names = readdirSync('src', { recursive: true, encoding: 'utf8' })
    .filter((f) => /\.(tsx?|jsx?)$/.test(f) && !f.endsWith('.d.ts'))
    .map((f) => f.replace(/\.\w+$/, '').toLowerCase())
  expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([])
})

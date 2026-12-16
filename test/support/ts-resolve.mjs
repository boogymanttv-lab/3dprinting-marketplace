// Lets `node --experimental-strip-types --import ./test/support/ts-resolve.mjs file.ts` import the app's extension-less TypeScript modules.
import { register } from 'node:module'
register('data:text/javascript,' + encodeURIComponent(`
import fs from 'node:fs'; import { fileURLToPath, pathToFileURL } from 'node:url'; import path from 'node:path'
export async function resolve(specifier, context, next) {
  let spec = specifier
  if (spec.startsWith('@/')) spec = pathToFileURL(path.resolve('src', spec.slice(2))).href
  if (spec.startsWith('file:') || spec.startsWith('.')) {
    const base = spec.startsWith('.') ? new URL(spec, context.parentURL).href : spec
    const file = fileURLToPath(base)
    for (const ext of ['.ts', '.tsx', '/index.ts']) if (!path.extname(file) && fs.existsSync(file + ext)) return next(pathToFileURL(file + ext).href, context)
    return next(base, context)
  }
  return next(spec, context)
}`))

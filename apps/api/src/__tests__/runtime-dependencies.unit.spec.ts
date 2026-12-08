import { readFileSync, readdirSync, statSync } from 'fs'
import { builtinModules } from 'module'
import { join } from 'path'
import { z } from 'zod'

// The backend image installs only the production tree of @acme/api, so a
// package that its runtime code imports but lists only in devDependencies is
// missing in the container ("Cannot find module …") while every local run and
// test still passes. Same lock as packages/core's runtime-dependencies spec.
const API_ROOT = join(__dirname, '..', '..')
const SCANNED = [join(API_ROOT, 'src'), join(API_ROOT, 'medusa-config.ts')]

const PackageJsonSchema = z.object({
  dependencies: z.record(z.string(), z.string()).default({}),
  peerDependencies: z.record(z.string(), z.string()).default({}),
})

const IMPORT_PATTERN =
  /(?:^|\s)(?:import|export)\s(?!type\s)[^'"]*?from\s+["']([^"'.][^"']*)["']|require(?:\.resolve)?\(\s*["']([^"'.][^"']*)["']|import\(\s*["']([^"'.][^"']*)["']/g

const isTestPath = (path: string): boolean =>
  /[\\/]__tests__[\\/]|[\\/]__fixtures__[\\/]|\.spec\.ts$|\.test\.ts$/.test(path)

const collectSourceFiles = (path: string): string[] => {
  if (!statSync(path).isDirectory()) {
    return path.endsWith('.ts') && !path.endsWith('.d.ts') && !isTestPath(path) ? [path] : []
  }
  return readdirSync(path).flatMap((entry) => collectSourceFiles(join(path, entry)))
}

const toPackageName = (specifier: string): string => {
  const parts = specifier.split('/')
  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]
}

const parsePackageJson = (raw: string): z.infer<typeof PackageJsonSchema> | null => {
  try {
    return PackageJsonSchema.parse(JSON.parse(raw))
  } catch {
    return null
  }
}

const readDeclaredPackages = (): Set<string> => {
  const parsed = parsePackageJson(readFileSync(join(API_ROOT, 'package.json'), 'utf8'))
  if (!parsed) {
    throw new Error('apps/api/package.json is not valid JSON with a dependencies map')
  }
  return new Set([...Object.keys(parsed.dependencies), ...Object.keys(parsed.peerDependencies)])
}

// Type declarations only; the compiled output never requires them.
const TYPE_ONLY = new Set(['@medusajs/types'])

describe('apps/api runtime dependencies', () => {
  it('declares every package its non-test source imports at runtime', () => {
    const declared = readDeclaredPackages()
    const builtins = new Set(builtinModules)
    const missing = new Map<string, string>()

    for (const file of SCANNED.flatMap(collectSourceFiles)) {
      const source = readFileSync(file, 'utf8')
      for (const match of source.matchAll(IMPORT_PATTERN)) {
        const specifier = match[1] ?? match[2] ?? match[3]
        if (!specifier || specifier.startsWith('node:')) {
          continue
        }
        const name = toPackageName(specifier)
        if (builtins.has(name) || TYPE_ONLY.has(name) || declared.has(name) || missing.has(name)) {
          continue
        }
        missing.set(name, file.slice(API_ROOT.length + 1))
      }
    }

    expect(Object.fromEntries(missing)).toEqual({})
  })
})

/**
 * Run both 50-case sample suites (everyday + system-build) and write latest JSON results.
 *
 *   cd web
 *   npm run test:sample50
 */
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const webRoot = join(dirname(fileURLToPath(import.meta.url)), '../..')
const files = ['everyday-50.json', 'system-build-50.json']

let failed = 0
for (const file of files) {
  console.log(`\n>>> sample50: ${file}`)
  const r = spawnSync(
    process.execPath,
    [
      join(webRoot, 'node_modules/tsx/dist/cli.mjs'),
      join(webRoot, 'server/rag/compare-harness.ts'),
      '--file',
      file,
      '--json',
      '--quiet',
    ],
    { cwd: webRoot, stdio: 'inherit', shell: false },
  )
  if (r.status !== 0) failed += 1
}

console.log('\n' + '='.repeat(72))
console.log(failed ? `sample50: ${failed}/${files.length} suites failed` : 'sample50: 2/2 suites passed')
process.exit(failed ? 1 : 0)

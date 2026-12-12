import { cpSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createServer } from 'vite'

// The dev server discovers credential.json and .data relative to its working directory.
// Copy only application inputs. Keep PGlite, migrations and Vite caches private to this run.
const project = resolve(import.meta.dirname, '../..')
const root = realpathSync(mkdtempSync(join(tmpdir(), 'pioneer-design-test-')))
process.on('exit', () => {
  process.chdir(project)
  rmSync(root, { recursive: true, force: true, maxRetries: 3 })
})
for (const name of ['src', 'assets', 'drizzle', 'package.json', 'tsconfig.json', 'vite.config.ts']) {
  cpSync(join(project, name), join(root, name), { recursive: true })
}
symlinkSync(join(project, 'node_modules'), join(root, 'node_modules'), 'junction')
process.chdir(root)
delete process.env.PIONEER_BOOTSTRAP
process.env.APP_DATA = join(root, '.data')

const server = await createServer({
  root,
  cacheDir: join(root, '.vite'),
  server: {
    port: 0,
    host: '127.0.0.1',
    watch: null,
    hmr: false,
    fs: { allow: [root, join(project, 'node_modules')] },
  },
})
await server.listen()
console.log('Design ready at ' + server.resolvedUrls.local[0])
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, async () => {
    await server.close()
    process.exit(0)
  })
}

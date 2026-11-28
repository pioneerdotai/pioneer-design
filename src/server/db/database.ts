import { cp, mkdir, mkdtemp, readdir, rename, rm } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { drizzle, type PgliteDatabase } from 'drizzle-orm/pglite'
import { migrate } from 'drizzle-orm/pglite/migrator'

export type Database = PgliteDatabase
type Connection = { client: PGlite; db: Database }

const connectionsKey = Symbol.for('pioneer-design.databases')
const state = globalThis as typeof globalThis & {
  [connectionsKey]?: Map<string, Promise<Connection>>
}
const connections = (state[connectionsKey] ??= new Map())

async function hasEntries(path: string) {
  try {
    return (await readdir(path)).length > 0
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw error
  }
}

async function seedDatabase(path: string) {
  const template = resolve('postgres-template')
  if (await hasEntries(path) || !await hasEntries(template)) return

  const staging = await mkdtemp(path + '.seed-')
  try {
    await cp(template, staging, { recursive: true })
    // Publish the complete database directory in one rename.
    await rename(staging, path)
  } finally {
    await rm(staging, { recursive: true, force: true })
  }
}

async function connect(path: string): Promise<Connection> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 })
  await seedDatabase(path)
  const client = new PGlite(path, {
    startParams: [...PGlite.defaultStartParams, '-c', 'shared_buffers=8MB', '-c', 'work_mem=2MB'],
  })
  const db = drizzle(client)
  try {
    await migrate(db, { migrationsFolder: resolve('drizzle') })
    return { client, db }
  } catch (error) {
    if (client.ready) await client.close()
    throw error
  }
}

export async function getDatabase(directory: string): Promise<Database> {
  const path = resolve(directory, 'design.pgdata')
  let connection = connections.get(path)
  if (!connection) {
    connection = connect(path).catch((error: unknown) => {
      connections.delete(path)
      throw error
    })
    connections.set(path, connection)
  }
  return (await connection).db
}

export async function closeDatabases() {
  const opened = await Promise.allSettled(connections.values())
  connections.clear()
  await Promise.all(opened.flatMap((entry) => entry.status === 'fulfilled' ? [entry.value.client.close()] : []))
}

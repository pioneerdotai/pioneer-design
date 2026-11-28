import { resolve } from 'node:path'
import { defineConfig } from 'drizzle-kit'

export default defineConfig({
  dialect: 'postgresql',
  driver: 'pglite',
  schema: './src/server/db/schema/*.ts',
  out: './drizzle',
  dbCredentials: {
    url: resolve(process.env.APP_DATA || '.data', 'design.pgdata'),
  },
})

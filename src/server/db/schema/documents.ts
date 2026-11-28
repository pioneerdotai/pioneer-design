import { boolean, customType, index, integer, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core'

const bytea = customType<{ data: Uint8Array; driverData: Uint8Array }>({
  dataType: () => 'bytea',
})

export const documents = pgTable('documents', {
  id: uuid('id').primaryKey().defaultRandom(),
  owner: text('owner').notNull(),
  title: text('title').notNull(),
  revision: integer('revision').notNull().default(1),
  content: bytea('content'),
  liveState: bytea('live_state'),
  liveStateCompressed: boolean('live_state_compressed').notNull().default(false),
  starred: boolean('starred').notNull().default(false),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
}, (table) => [
  index('documents_owner_updated_at').on(table.owner, table.updatedAt),
])

export const revisions = pgTable('document_revisions', {
  documentId: uuid('document_id').notNull().references(() => documents.id, { onDelete: 'cascade' }),
  revision: integer('revision').notNull(),
  userId: text('user_id').notNull(),
  agentId: text('agent_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, table => [primaryKey({ columns: [table.documentId, table.revision] })])

// The current checkpoint lives on documents; this journal is only its replay tail.
export const documentUpdates = pgTable('document_updates', {
  documentId: uuid('document_id').notNull().references(() => documents.id, { onDelete: 'cascade' }),
  revision: integer('revision').notNull(),
  update: bytea('update').notNull(),
}, table => [primaryKey({ columns: [table.documentId, table.revision] })])

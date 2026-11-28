import { and, asc, desc, eq, isNotNull, isNull, sql } from 'drizzle-orm'
import { mergeUpdates } from 'yjs'
import { maxTitleLength, type DocumentAction, type DocumentInfo } from '../../shared/documents'
import { RequestError, type Actor } from '../pioneer/auth'
import type { Database } from './database'
import { decodeCheckpoint, encodeCheckpoint } from './checkpoint-codec'
import { documents, documentUpdates, revisions } from './schema/documents'

const projection = {
  id: documents.id,
  owner: documents.owner,
  title: documents.title,
  revision: documents.revision,
  hasContent: sql<boolean>`${documents.content} IS NOT NULL OR ${documents.liveState} IS NOT NULL`,
  starred: documents.starred,
  updatedAt: documents.updatedAt,
  deletedAt: documents.deletedAt,
}

type MetadataRow = Omit<DocumentInfo, 'canPurge' | 'updatedAt' | 'deletedAt'> & {
  updatedAt: Date; deletedAt: Date | null
}

function metadata(row: MetadataRow, userId: string): DocumentInfo {
  return {
    ...row, canPurge: !!row.deletedAt && row.owner === userId,
    updatedAt: row.updatedAt.toISOString(), deletedAt: row.deletedAt?.toISOString() ?? null,
  }
}

export async function listDocuments(db: Database, userId: string, includeTrash: boolean) {
  const rows = await db.select(projection).from(documents)
    .where(includeTrash ? undefined : isNull(documents.deletedAt))
    .orderBy(desc(documents.updatedAt), desc(documents.id))
  return rows.map(row => metadata(row, userId))
}

export async function createDocument(db: Database, actor: Actor, title: string, content: Uint8Array | null) {
  return db.transaction(async tx => {
    const [row] = await tx.insert(documents).values({ owner: actor.userId, title, content }).returning(projection)
    await tx.insert(revisions).values({ documentId: row.id, revision: row.revision, userId: actor.userId, agentId: actor.agentId })
    return metadata(row, actor.userId)
  })
}

export async function requireDocument(db: Database, userId: string, id: string) {
  const [row] = await db.select(projection).from(documents).where(eq(documents.id, id))
  if (!row) throw new RequestError(404, 'Design not found.')
  return metadata(row, userId)
}

export async function getDocumentContent(db: Database, id: string) {
  const [row] = await db.select({
    content: documents.content, liveState: documents.liveState, compressed: documents.liveStateCompressed,
  })
    .from(documents).where(eq(documents.id, id))
  if (!row?.liveState) return { content: row?.content ?? null, updates: [] }
  const tail = await db.select({ update: documentUpdates.update }).from(documentUpdates)
    .where(eq(documentUpdates.documentId, id)).orderBy(asc(documentUpdates.revision))
  const checkpoint = await decodeCheckpoint(row.liveState, row.compressed)
  return { content: row.content, updates: [checkpoint, ...tail.map(record => record.update)] }
}

type Write = DocumentAction | { action: 'save'; content: Uint8Array }

export async function updateDocument(db: Database, actor: Actor, info: DocumentInfo, revision: number, change: Write) {
  const current = and(eq(documents.id, info.id), eq(documents.revision, revision))
  const active = and(current, isNull(documents.deletedAt))
  if (change.action === 'duplicate') {
    const suffix = ' (copy)'
    const title = info.title.slice(0, maxTitleLength - suffix.length) + suffix
    return db.transaction(async tx => {
      const [source] = await tx.select({ id: documents.id }).from(documents).where(active)
      if (!source) return
      const { content, updates } = await getDocumentContent(tx, source.id)
      const checkpoint = updates.length
        ? await encodeCheckpoint(updates.length === 1 ? updates[0] : mergeUpdates(updates))
        : undefined
      const [row] = await tx.insert(documents).values({
        owner: actor.userId,
        title,
        content,
        liveState: checkpoint?.state ?? null,
        liveStateCompressed: checkpoint?.compressed ?? false,
      }).returning(projection)
      await tx.insert(revisions).values({ documentId: row.id, revision: row.revision, userId: actor.userId, agentId: actor.agentId })
      return metadata(row, actor.userId)
    })
  }

  const revisionUpdate = sql<number>`${documents.revision} + 1`
  const now = new Date()
  let values
  switch (change.action) {
    case 'save':
      values = { content: change.content, updatedAt: now, revision: revisionUpdate }
      break
    case 'rename':
      values = { title: change.title, updatedAt: now, revision: revisionUpdate }
      break
    case 'star':
      values = { starred: change.starred }
      break
    case 'trash':
      values = { deletedAt: now, revision: revisionUpdate }
      break
    case 'restore':
      values = { deletedAt: null, revision: revisionUpdate }
      break
  }
  const condition = change.action === 'restore' ? and(current, isNotNull(documents.deletedAt))
    : change.action === 'save' ? and(active, isNull(documents.liveState)) : active
  return db.transaction(async tx => {
    const [row] = await tx.update(documents).set(values).where(condition).returning(projection)
    if (!row) return
    if (row.revision !== revision) await tx.insert(revisions).values({
      documentId: row.id, revision: row.revision, userId: actor.userId, agentId: actor.agentId,
    })
    return metadata(row, actor.userId)
  })
}

export async function purgeDocument(db: Database, userId: string, info: DocumentInfo, revision: number) {
  if (info.owner !== userId) throw new RequestError(403, 'Only the creator can delete this design permanently.')
  const [row] = await db.delete(documents)
    .where(and(eq(documents.id, info.id), eq(documents.revision, revision), eq(documents.owner, userId), isNotNull(documents.deletedAt)))
    .returning({ id: documents.id })
  return Boolean(row)
}

export async function storeLiveCheckpoint(db: Database, info: DocumentInfo, state: Uint8Array) {
  const checkpoint = await encodeCheckpoint(state)
  const [row] = await db.update(documents).set({
    liveState: checkpoint.state, liveStateCompressed: checkpoint.compressed,
  })
    .where(and(eq(documents.id, info.id), eq(documents.revision, info.revision),
      isNull(documents.deletedAt), isNull(documents.liveState)))
    .returning({ id: documents.id })
  if (!row) throw new RequestError(409, 'Design changed. Reopen it and try again.')
}

export async function storeLiveUpdate(
  db: Database, info: DocumentInfo, actor: Actor, update: Uint8Array, checkpoint?: Uint8Array,
) {
  const encoded = checkpoint && await encodeCheckpoint(checkpoint)
  return db.transaction(async tx => {
    const [row] = await tx.update(documents).set({
      liveState: encoded?.state, liveStateCompressed: encoded?.compressed,
      content: null, revision: info.revision + 1, updatedAt: new Date(),
    }).where(and(eq(documents.id, info.id), eq(documents.revision, info.revision), isNull(documents.deletedAt)))
      .returning(projection)
    if (!row) throw new RequestError(409, 'Design changed. Reopen it and try again.')
    if (checkpoint) {
      await tx.delete(documentUpdates).where(eq(documentUpdates.documentId, info.id))
    } else {
      await tx.insert(documentUpdates).values({ documentId: row.id, revision: row.revision, update })
    }
    await tx.insert(revisions).values({
      documentId: row.id, revision: row.revision, userId: actor.userId, agentId: actor.agentId,
    })
    return metadata(row, actor.userId)
  })
}

export async function listRevisions(db: Database, id: string) {
  return db.select({
    revision: revisions.revision, userId: revisions.userId, agentId: revisions.agentId, createdAt: revisions.createdAt,
  }).from(revisions).where(eq(revisions.documentId, id)).orderBy(desc(revisions.revision)).limit(100)
}

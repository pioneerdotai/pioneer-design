import { expect, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as Y from 'yjs'
import { applyLiveUpdates, liveUpdates, persistLiveUpdate } from '../src/server/collaboration/room'
import { closeDatabases, getDatabase } from '../src/server/db/database'
import { createDocument, getDocumentContent, updateDocument } from '../src/server/db/documents'

test('checkpoints replace the replay tail and duplicate keeps later edits', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'design-journal-test-'))
  const doc = new Y.Doc()
  const recovered = new Y.Doc()
  const actor = { userId: 'test-user', name: 'Test' }
  try {
    const db = await getDatabase(directory)
    let info = await createDocument(db, actor, 'Journal test', null)
    const updates = await liveUpdates(db, info)
    applyLiveUpdates(doc, updates)
    const values = doc.getMap('journal-test')
    let delta: Uint8Array | undefined
    doc.on('update', update => { delta = update })
    for (let edit = 1; edit <= 129; edit++) {
      values.set('value', edit)
      const before = info
      info = await persistLiveUpdate(db, info, actor, doc, updates, delta!)
      if (edit === 128) expect(updates).toHaveLength(1)
      if (edit === 129) {
        await expect(persistLiveUpdate(db, before, actor, doc, updates, delta!)).rejects.toThrow('Design changed')
        expect(updates).toHaveLength(2)
      }
    }
    expect((await getDocumentContent(db, info.id)).updates).toHaveLength(2)
    const duplicate = await updateDocument(db, actor, info, info.revision, { action: 'duplicate' })
    expect(duplicate?.revision).toBe(1)
    const stored = await getDocumentContent(db, duplicate!.id)
    expect(stored.updates).toHaveLength(1)
    applyLiveUpdates(recovered, stored.updates)
    expect(recovered.getMap('journal-test').get('value')).toBe(129)
  } finally {
    doc.destroy()
    recovered.destroy()
    await closeDatabases()
    await rm(directory, { recursive: true })
  }
})

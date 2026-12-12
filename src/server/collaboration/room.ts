import { createEditor } from '@open-pencil/core'
import { exportFigFile, parseFigFile, setFigCanvasCompressor } from '@open-pencil/core/io/formats/fig'
import { buildFigKiwi, loadFigDataCompressor } from '@open-pencil/kiwi/fig/container'
import { readRoot } from '@open-pencil/collab'
import { SceneGraph } from '@open-pencil/scene-graph'
import * as Y from 'yjs'
import { bindScene } from '../../shared/scene-sync'
import { maxUpdateBytes, type Participant, type ServerMessage } from '../../shared/collaboration'
import type { DocumentInfo } from '../../shared/documents'
import { getDocumentContent, storeLiveCheckpoint, storeLiveUpdate } from '../db/documents'
import type { Database } from '../db/database'
import { RequestError, type Actor } from '../pioneer/auth'

setFigCanvasCompressor(async ({ schemaDeflated, kiwiData, compressionLevel = 3, figKiwiVersion = 101 }) =>
  buildFigKiwi(schemaDeflated, kiwiData, figKiwiVersion, await loadFigDataCompressor(compressionLevel)))

type Peer = { send: (message: ServerMessage) => void; close: () => void; participant: Participant }
type Room = {
  peers: Map<string, Peer>
  agents: Map<string, { participant: Participant; timer: ReturnType<typeof setTimeout> }>
}
const rooms = new Map<string, Room>()
type ResidentDocument = { db: Database; revision: number; doc: Y.Doc; updates: Uint8Array[] }
const resident = new Map<string, ResidentDocument>()
const queue = new Map<string, Promise<unknown>>()

export function withDocument<T>(id: string, work: () => Promise<T>): Promise<T> {
  const current = (queue.get(id) ?? Promise.resolve()).catch(() => {}).then(work)
  queue.set(id, current)
  return current.finally(() => { if (queue.get(id) === current) queue.delete(id) })
}

export function roomFor(id: string) {
  let room = rooms.get(id)
  if (!room) {
    room = { peers: new Map(), agents: new Map() }
    rooms.set(id, room)
  }
  return room
}

export function participants(room: Room): Participant[] {
  return [...Array.from(room.peers.values(), peer => peer.participant), ...Array.from(room.agents.values(), agent => agent.participant)]
}

export function broadcast(id: string, message: ServerMessage, except?: string) {
  for (const [connection, peer] of rooms.get(id)?.peers ?? []) {
    if (connection !== except) peer.send(message)
  }
}

export function releaseRoom(id: string) {
  const room = rooms.get(id)
  if (!room?.peers.size) {
    resident.get(id)?.doc.destroy()
    resident.delete(id)
    if (room && !room.agents.size) rooms.delete(id)
  }
}

export function reconnectParticipants(id: string) {
  for (const peer of rooms.get(id)?.peers.values() ?? []) peer.close()
}

export function closeRooms() {
  for (const [id, room] of rooms) {
    for (const agent of room.agents.values()) clearTimeout(agent.timer)
    reconnectParticipants(id)
  }
  rooms.clear()
  for (const entry of resident.values()) entry.doc.destroy()
  resident.clear()
}

export function publishAgent(id: string, actor: Actor, pointer?: Participant['pointer']) {
  const room = rooms.get(id)
  if (!room?.peers.size || !actor.agentId) return
  const key = 'agent:' + actor.agentId
  clearTimeout(room.agents.get(key)?.timer)
  const participant: Participant = {
    id: key, kind: 'agent', name: actor.name, userId: actor.userId, agentId: actor.agentId, pointer,
  }
  const timer = setTimeout(() => {
    room.agents.delete(key)
    broadcast(id, { type: 'presence', participants: participants(room) })
    releaseRoom(id)
  }, 10000)
  timer.unref?.()
  room.agents.set(key, { participant, timer })
  broadcast(id, { type: 'presence', participants: participants(room) })
}

export async function liveUpdates(db: Database, info: DocumentInfo) {
  const row = await getDocumentContent(db, info.id)
  if (row.updates.length) return row.updates
  const graph = row.content ? await parseFigFile(Uint8Array.from(row.content).buffer) : new SceneGraph()
  const editor = createEditor({ graph })
  if (!row.content) editor.setPageColor({ r: 30 / 255, g: 30 / 255, b: 30 / 255, a: 1 })
  const doc = new Y.Doc()
  const binding = bindScene(editor, doc)
  try {
    binding.share()
    const state = Y.encodeStateAsUpdate(doc)
    if (!readRoot(doc.getMap('meta'))) throw new Error('Design has no collaboration root.')
    if (state.length > maxUpdateBytes) throw new RequestError(413, 'Design is too large for collaboration.')
    await storeLiveCheckpoint(db, info, state)
    return [state]
  } finally {
    binding.dispose()
    editor.dispose()
    doc.destroy()
  }
}

export function applyLiveUpdates(doc: Y.Doc, updates: readonly Uint8Array[]) {
  doc.transact(() => {
    for (const update of updates) Y.applyUpdate(doc, update, 'server')
  }, 'server')
}

// Only open WebSocket documents are kept in memory. The caller takes exclusive
// ownership under withDocument and returns the doc only after a committed edit.
export async function takeLiveDocument(db: Database, info: DocumentInfo): Promise<ResidentDocument> {
  const entry = resident.get(info.id)
  resident.delete(info.id)
  if (entry?.db === db && entry.revision === info.revision) return entry
  entry?.doc.destroy()
  const updates = await liveUpdates(db, info)
  const doc = new Y.Doc()
  try {
    applyLiveUpdates(doc, updates)
    return { db, revision: info.revision, doc, updates }
  } catch (error) {
    doc.destroy()
    throw error
  }
}

export function retainLiveDocument(id: string, entry: ResidentDocument) {
  const bytes = entry.updates.reduce((sum, update) => sum + update.byteLength, 0)
  if (!rooms.get(id)?.peers.size || bytes > 2 * 1024 * 1024) {
    entry.doc.destroy()
    return
  }
  resident.set(id, entry)
  if (resident.size > 4) {
    const oldest = resident.keys().next().value!
    resident.get(oldest)!.doc.destroy()
    resident.delete(oldest)
  }
}

export async function persistLiveUpdate(
  db: Database, info: DocumentInfo, actor: Actor, doc: Y.Doc, updates: Uint8Array[], delta: Uint8Array,
) {
  if (delta.byteLength > maxUpdateBytes) throw new RequestError(413, 'Design update is too large.')
  const checkpointBytes = updates[0].byteLength
  const tailBytes = updates.slice(1).reduce((sum, update) => sum + update.byteLength, delta.byteLength)
  const checkpointDue = updates.length >= 128 || tailBytes >= Math.max(16 * 1024, checkpointBytes / 4)
    || checkpointBytes + tailBytes > maxUpdateBytes
  const checkpoint = checkpointDue ? Y.encodeStateAsUpdate(doc) : undefined
  if (checkpoint && checkpoint.byteLength > maxUpdateBytes) throw new RequestError(413, 'Design is too large.')
  const saved = await storeLiveUpdate(db, info, actor, delta, checkpoint)
  if (checkpoint) updates.splice(0, updates.length, checkpoint)
  else updates.push(delta)
  return saved
}

export function openLiveScene(updates: readonly Uint8Array[]) {
  const doc = new Y.Doc()
  const editor = createEditor({ graph: new SceneGraph() })
  const binding = bindScene(editor, doc)
  let bound = true
  const flush = () => {
    if (bound) {
      bound = false
      binding.dispose()
    }
  }
  const dispose = () => {
    flush()
    editor.dispose()
    doc.destroy()
  }
  try {
    applyLiveUpdates(doc, updates)
    if (!editor.graph.getPages().some(page => page.parentId === editor.graph.rootId)) throw new Error('Design has no pages.')
    return { doc, editor, flush, dispose }
  } catch (error) {
    dispose()
    throw error
  }
}

export async function exportLiveFig(updates: readonly Uint8Array[], title: string) {
  const scene = openLiveScene(updates)
  try {
    return await exportFigFile(scene.editor.graph, { documentName: title })
  } finally {
    scene.dispose()
  }
}

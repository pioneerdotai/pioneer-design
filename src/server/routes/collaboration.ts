import { defineWebSocketHandler } from 'nitro'
import { readRoot } from '@open-pencil/collab'
import * as Y from 'yjs'
import { z } from 'zod'
import { MessageReader, decodeUpdate, encodeUpdate, sendMessage, type Participant, type ServerMessage } from '../../shared/collaboration'
import { documentIdPattern } from '../../shared/documents'
import { getDatabase, type Database } from '../db/database'
import { requireDocument } from '../db/documents'
import { authenticateUser, RequestError, type Actor } from '../pioneer/auth'
import { broadcast, liveUpdates, participants, persistLiveUpdate, releaseRoom, retainLiveDocument, roomFor, takeLiveDocument, withDocument } from '../collaboration/room'

const incoming = z.discriminatedUnion('type', [
  z.object({ type: z.literal('update'), state: z.string() }),
  z.object({
    type: z.literal('presence'),
    pointer: z.object({
      x: z.number().finite(), y: z.number().finite(), pageId: z.string().max(160),
      selection: z.array(z.string().max(160)).max(100),
    }).optional(),
    view: z.object({
      pageId: z.string().min(1).max(160), x: z.number().finite(), y: z.number().finite(),
      zoom: z.number().positive().max(256),
    }).optional(),
  }),
  z.object({ type: z.literal('ping') }),
])
type Context = {
  id: string; actor: Actor; db: Database; reader: MessageReader;
  frames: number; participant?: Participant; queue?: Promise<unknown>; closed?: boolean
}

export default defineWebSocketHandler({
  async upgrade(request) {
    try {
      const actor = await authenticateUser(request)
      const id = new URL(request.url).searchParams.get('document') ?? ''
      if (!documentIdPattern.test(id)) return new Response(null, { status: 400 })
      const db = await getDatabase(actor.directory)
      const info = await requireDocument(db, actor.userId, id)
      if (info.deletedAt) return new Response(null, { status: 404 })
      return { context: { id, db, actor, reader: new MessageReader(), frames: 0 } satisfies Context }
    } catch (error) {
      return new Response(null, { status: error instanceof RequestError ? error.status : 500 })
    }
  },
  async open(peer) {
    const context = peer.context as Context
    const { id, db, actor } = context
    const send = (message: ServerMessage) => {
      if (context.closed) return
      try { sendMessage(text => peer.send(text), message) }
      catch { peer.close(1011, 'Collaboration send failed') }
    }
    await withDocument(id, async () => {
      try {
        const info = await requireDocument(db, actor.userId, id)
        if (info.deletedAt) throw new RequestError(404, 'Design not found.')
        const updates = await liveUpdates(db, info)
        const state = updates.length === 1 ? updates[0] : Y.mergeUpdates(updates)
        if (context.closed) return
        const room = roomFor(id)
        const participant: Participant = { id: peer.id, userId: actor.userId, name: actor.name, kind: 'person' }
        context.participant = participant
        room.peers.set(peer.id, { send, close: () => peer.close(1012, 'Reopen design'), participant })
        send({ type: 'sync', state: encodeUpdate(state), doc: info, connection: peer.id, participants: participants(room) })
        broadcast(id, { type: 'presence', participants: participants(room) }, peer.id)
      } catch (error) {
        send({ type: 'error', message: error instanceof Error ? error.message : 'Design could not open.' })
        peer.close(1008, 'Design could not open')
      }
    })
  },
  async message(peer, message) {
    const context = peer.context as Context
    const { id, actor, db, participant } = context
    if (!participant || context.closed) return
    if (++context.frames > 380) return peer.close(1009, 'Collaboration backpressure')
    const send = roomFor(id).peers.get(peer.id)?.send
    const text = message.text()
    const pending = (context.queue ?? Promise.resolve()).then(async () => {
      if (context.closed) return
      try {
        const data = context.reader.read(text)
        if (data === undefined) return
        const input = incoming.parse(data)
        if (input.type === 'ping') return send?.({ type: 'pong' })
        if (input.type === 'presence') {
          participant.pointer = input.pointer
          participant.view = input.view
          return broadcast(id, { type: 'presence', participants: participants(roomFor(id)) }, peer.id)
        }
        await withDocument(id, async () => {
          const info = await requireDocument(db, actor.userId, id)
          if (info.deletedAt) throw new RequestError(404, 'Design not found.')
          const update = decodeUpdate(input.state)
          const entry = await takeLiveDocument(db, info)
          const { doc, updates } = entry
          let retained = false
          try {
            const root = readRoot(doc.getMap('meta'))
            let changed = false
            const markChanged = () => { changed = true }
            doc.on('update', markChanged)
            Y.applyUpdate(doc, update)
            doc.off('update', markChanged)
            if (readRoot(doc.getMap('meta')) !== root || !root || !doc.getMap('nodes').has(root))
              throw new RequestError(400, 'Update changed the design root.')
            const saved = changed ? await persistLiveUpdate(db, info, actor, doc, updates, update) : info
            const { revision, updatedAt } = saved
            if (changed) {
              entry.revision = revision
              retainLiveDocument(id, entry)
              retained = true
              broadcast(id, { type: 'update', state: input.state, revision, updatedAt }, peer.id)
            }
            send?.({ type: 'ack', revision, updatedAt })
          } finally { if (!retained) doc.destroy() }
        })
      } catch (error) {
        send?.({ type: 'error', message: error instanceof RequestError ? error.message : 'Invalid design update.' })
        peer.close(1008, 'Design update rejected')
      }
    }).finally(() => { context.frames-- })
    context.queue = pending
    await pending
  },
  close(peer) {
    const context = peer.context as Context
    context.closed = true
    if (!context.participant) return
    const room = roomFor(context.id)
    room.peers.delete(peer.id)
    broadcast(context.id, { type: 'presence', participants: participants(room) })
    releaseRoom(context.id)
  },
  error(peer) { peer.close(1011, 'Collaboration connection failed') },
})

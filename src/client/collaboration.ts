import { ref, shallowRef } from 'vue'
import type { ProfileIdentity } from '@pioneercompany/app-sdk/client'
import type { Editor } from '@open-pencil/core'
import * as Y from 'yjs'
import { bindScene } from '../shared/scene-sync'
import { MessageReader, decodeUpdate, encodeUpdate, sendMessage, type Participant, type Pointer, type PresenceView, type ServerMessage } from '../shared/collaboration'
import { pioneerUserIdPattern, type DocumentInfo } from '../shared/documents'
import { getAppClient } from './client-api'

const remote = Symbol('server update')

export type DesignParticipant = Participant & { self: boolean; avatarUrl?: string }

export function joinDesign(editor: Editor, opening: DocumentInfo) {
  const doc = shallowRef(opening)
  const participants = shallowRef<DesignParticipant[]>([])
  const connected = ref(false)
  const pending = ref(false)
  const ready = ref(false)
  const error = ref('')
  const shared = new Y.Doc()
  editor.setReadOnly(true)
  const binding = bindScene(editor, shared)
  let socket: WebSocket | undefined
  let stopped = false
  let connection = ''
  let queued: Uint8Array[] = []
  let inFlight: Uint8Array | undefined
  let retry: ReturnType<typeof setTimeout> | undefined
  let sendTimer: ReturnType<typeof setTimeout> | undefined
  let heartbeat: ReturnType<typeof setInterval> | undefined
  let lastPong = 0
  let pointer: Pointer | undefined
  let view: PresenceView | undefined
  let presenceTimer: ReturnType<typeof setTimeout> | undefined
  const profiles = new Map<string, { name: string; avatarUrl?: string }>()
  const attempted = new Map<string, number>()
  const profilesKey = (person: Participant) => person.kind === 'agent' ? 'agent:' + person.agentId : 'human:' + person.userId
  let latestParticipants: Participant[] = []

  function send(value: unknown) {
    if (socket?.readyState !== WebSocket.OPEN) throw new Error('Design connection interrupted.')
    sendMessage(text => socket!.send(text), value)
  }

  function sendPending() {
    if (!connected.value || inFlight || !queued.length) return
    inFlight = queued.length === 1 ? queued[0] : Y.mergeUpdates(queued)
    queued = []
    try { send({ type: 'update', state: encodeUpdate(inFlight) }) }
    catch (cause) {
      error.value = cause instanceof Error ? cause.message : String(cause)
      socket?.close()
    }
  }

  shared.on('update', (update, origin) => {
    if (stopped || origin === remote) return
    queued.push(update)
    if (queued.length > 16) queued = [Y.mergeUpdates(queued)]
    pending.value = true
    if (!sendTimer) sendTimer = setTimeout(() => { sendTimer = undefined; sendPending() }, 55)
  })

  async function synchronize(message: Extract<ServerMessage, { type: 'sync' }>) {
    Y.applyUpdate(shared, decodeUpdate(message.state), remote)
    doc.value = message.doc
    editor.state.documentName = message.doc.title
    connection = message.connection
    updateParticipants(message.participants)
    if (!editor.graph.getPages().some(page => page.id === editor.state.currentPageId)) {
      const page = editor.graph.getPages()[0]
      if (page) await editor.switchPage(page.id)
    }
    editor.setReadOnly(false)
    connected.value = true
    schedulePresence()
    ready.value = true
    error.value = ''
    sendPending()
  }

  function showParticipants() {
    participants.value = latestParticipants.map(person => {
      const profile = profiles.get(profilesKey(person))
      return {
        ...person,
        self: person.id === connection,
        name: profile?.name || person.name,
        avatarUrl: profile?.avatarUrl,
      }
    })
  }

  function updateParticipants(list: Participant[]) {
    latestParticipants = list
    showParticipants()
    const query = new Map<string, ProfileIdentity>()
    const now = Date.now()
    for (const person of latestParticipants) {
      const id = person.kind === 'agent' ? person.agentId : person.userId
      const key = profilesKey(person)
      if (!id || !pioneerUserIdPattern.test(id) || profiles.has(key) || now - (attempted.get(key) ?? 0) < 30000) continue
      query.set(key, { type: person.kind === 'agent' ? 'agent' : 'human', id })
      if (query.size === 64) break
    }
    if (!query.size) return
    for (const key of query.keys()) attempted.set(key, now)
    void getAppClient().then(async ({ profiles: api }) => {
      const result = await api.resolve({
        includeSelf: list.some(person => person.id === connection && pioneerUserIdPattern.test(person.userId)),
        identities: [...query.values()],
      })
      if (stopped) return
      for (const profile of result.self ? [...result.profiles, result.self] : result.profiles) {
        profiles.set(profile.type + ':' + profile.id, {
          name: profile.displayName.trim() || profile.nickname.trim(),
          avatarUrl: api.avatarUrl(profile) ?? undefined,
        })
      }
      showParticipants()
    }).catch(() => {})
  }

  async function connect() {
    clearTimeout(retry)
    if (stopped || (socket && socket.readyState < WebSocket.CLOSING)) return
    try {
      const url = (await getAppClient()).webSocketUrl('collaboration?' + new URLSearchParams({ document: doc.value.id }))
      if (stopped) return
      const stream = new WebSocket(url)
      socket = stream
      const reader = new MessageReader()
      let receiving = Promise.resolve()
      stream.onopen = () => {
        lastPong = Date.now()
        heartbeat = setInterval(() => {
          if (Date.now() - lastPong > 35000) stream.close()
          else send({ type: 'ping' })
        }, 10000)
      }
      stream.onmessage = event => {
        receiving = receiving.then(async () => {
          if (socket !== stream || stopped) return
          const message = reader.read(String(event.data)) as ServerMessage | undefined
          if (!message) return
          if (message.type === 'sync') {
            await synchronize(message)
          } else if (message.type === 'presence') updateParticipants(message.participants)
          else if (message.type === 'pong') lastPong = Date.now()
          else if (message.type === 'error') error.value = message.message
          else if (message.type === 'document') {
            doc.value = { ...doc.value, title: message.title, revision: message.revision, updatedAt: message.updatedAt }
            editor.state.documentName = message.title
          } else {
            if (message.type === 'update') {
              Y.applyUpdate(shared, decodeUpdate(message.state), remote)
              if (!editor.graph.getPages().some(page => page.id === editor.state.currentPageId)) {
                const page = editor.graph.getPages()[0]
                if (page) await editor.switchPage(page.id)
              }
            } else {
              inFlight = undefined
              pending.value = queued.length > 0
              sendPending()
            }
            doc.value = { ...doc.value, revision: message.revision, updatedAt: message.updatedAt, hasContent: true }
          }
        }).catch(cause => {
          error.value = cause instanceof Error ? cause.message : String(cause)
          stream.close(1000, 'Invalid collaboration message')
        })
      }
      stream.onclose = event => {
        clearInterval(heartbeat)
        if (socket !== stream) return
        socket = undefined
        connected.value = false
        editor.setReadOnly(true)
        latestParticipants = []
        showParticipants()
        if (inFlight) {
          queued.unshift(inFlight)
          inFlight = undefined
        }
        if (stopped) return
        if (event.code !== 1008) {
          if (!ready.value) error.value = error.value || 'Design connection failed. Reconnecting…'
          retry = setTimeout(() => void connect(), 1200)
        }
      }
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : String(cause)
    }
  }

  // Coalesce movement but always deliver the final viewport, including after reconnect.
  function schedulePresence() {
    if (!connected.value || presenceTimer || stopped) return
    presenceTimer = setTimeout(() => {
      presenceTimer = undefined
      if (connected.value && socket?.readyState === WebSocket.OPEN) send({ type: 'presence', pointer, view })
    }, 45)
  }

  function publishView(next: PresenceView) {
    view = next
    if (pointer?.pageId !== next.pageId) pointer = undefined
    schedulePresence()
  }

  function publishPointer(x: number, y: number) {
    pointer = { x, y, pageId: editor.state.currentPageId, selection: [...editor.state.selectedIds].slice(0, 100) }
    schedulePresence()
  }

  function clearPointer() {
    if (!pointer) return
    pointer = undefined
    schedulePresence()
  }

  async function flush() {
    await Promise.resolve()
    sendPending()
    const until = Date.now() + 5000
    while (pending.value && Date.now() < until && connected.value)
      await new Promise(resolve => setTimeout(resolve, 50))
    return !pending.value
  }

  void connect()
  return {
    doc, participants, connected, pending, ready, error, connect, flush, publishView, publishPointer, clearPointer,
    // The graph sync publishes embedded images when the layer is created.
    // Referenced Figma images arrive later, without a second layer edit.
    shareImages(images: ReadonlyMap<string, Uint8Array>) {
      if (stopped || !images.size) return
      const storage = shared.getMap<Uint8Array>('images')
      shared.transact(() => {
        for (const [hash, data] of images) if (!storage.has(hash)) storage.set(hash, data)
      })
    },
    dispose() {
      stopped = true
      clearTimeout(retry)
      clearTimeout(sendTimer)
      clearTimeout(presenceTimer)
      clearInterval(heartbeat)
      socket?.close()
      binding.dispose()
      shared.destroy()
    },
  }
}

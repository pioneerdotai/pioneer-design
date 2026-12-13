import type { DocumentInfo } from './documents'

export const maxUpdateBytes = 32 * 1024 * 1024
const chunkSize = 128 * 1024
const maxText = Math.ceil(maxUpdateBytes / 3) * 4 + 4096

export type Pointer = { pageId: string; x: number; y: number; selection: string[] }
export type PresenceView = { pageId: string; x: number; y: number; zoom: number }
export type Participant = { id: string; userId: string; agentId?: string; name: string; kind: 'person' | 'agent'; pointer?: Pointer; view?: PresenceView }

export type ServerMessage =
  | { type: 'sync'; state: string; doc: DocumentInfo; connection: string; participants: Participant[] }
  | { type: 'update'; state: string; revision: number; updatedAt: string | null }
  | { type: 'ack'; revision: number; updatedAt: string | null }
  | { type: 'document'; title: string; revision: number; updatedAt: string | null }
  | { type: 'presence'; participants: Participant[] }
  | { type: 'error'; message: string }
  | { type: 'pong' }

export function encodeUpdate(bytes: Uint8Array) {
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 16384)
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 16384))
  return btoa(binary)
}

export function decodeUpdate(value: string) {
  if (value.length > maxText) throw new Error('Collaboration update is too large.')
  const result = Uint8Array.from(atob(value), c => c.charCodeAt(0))
  if (result.length > maxUpdateBytes) throw new Error('Collaboration update is too large.')
  return result
}

export function sendMessage(send: (text: string) => void, value: unknown) {
  const text = JSON.stringify(value)
  if (text.length > maxText) throw new Error('Collaboration message is too large.')
  if (text.length <= chunkSize) return send(text)
  const total = Math.ceil(text.length / chunkSize)
  for (let index = 0; index < total; index++) {
    send(JSON.stringify({ type: 'frame', index, total, data: text.slice(index * chunkSize, (index + 1) * chunkSize) }))
  }
}

export class MessageReader {
  private pending?: { parts: string[]; total: number; started: number }
  read(text: string): unknown {
    if (text.length > chunkSize * 6 + 256) throw new Error('Collaboration frame is too large.')
    const frame = JSON.parse(text)
    if (frame?.type !== 'frame') {
      if (this.pending) throw new Error('Unexpected collaboration frame.')
      return frame
    }
    const { index, total, data } = frame
    if (!Number.isInteger(index) || !Number.isInteger(total) || total < 2 ||
      total > Math.ceil(maxText / chunkSize) || typeof data !== 'string' || data.length > chunkSize) {
      throw new Error('Invalid collaboration frame.')
    }
    if (index === 0) this.pending = { parts: [], total, started: Date.now() }
    const pending = this.pending
    if (!pending || pending.total !== total || pending.parts.length !== index || Date.now() - pending.started > 30000)
      throw new Error('Invalid collaboration frame order.')
    pending.parts.push(data)
    if (pending.parts.length !== total) return
    this.pending = undefined
    const joined = pending.parts.join('')
    if (joined.length > maxText) throw new Error('Collaboration message is too large.')
    return JSON.parse(joined)
  }
}

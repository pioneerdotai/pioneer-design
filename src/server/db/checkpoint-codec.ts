import { constants, zstdCompress, zstdDecompress } from 'node:zlib'
import { promisify } from 'node:util'
import { maxUpdateBytes } from '../../shared/collaboration'

const compress = promisify(zstdCompress)
const decompress = promisify(zstdDecompress)

export async function encodeCheckpoint(state: Uint8Array) {
  if (state.byteLength >= 16 * 1024) {
    const data = await compress(state, { params: { [constants.ZSTD_c_compressionLevel]: 1 } })
    if (data.byteLength < state.byteLength * 0.8) return { state: data, compressed: true }
  }
  return { state, compressed: false }
}

export function decodeCheckpoint(state: Uint8Array, compressed: boolean) {
  return compressed ? decompress(state, { maxOutputLength: maxUpdateBytes }) : state
}

import { lookup } from 'node:dns/promises'
import { get } from 'node:https'
import { isIP } from 'node:net'
import ipaddr from 'ipaddr.js'
import { limit } from '../shared/documents'
import { RequestError } from './pioneer/auth'

// The App View can only fetch its own origin. Make one anonymous request to a
// public HTTPS server. Pin the checked address and keep the original TLS name.
export async function remoteFig(address: string) {
  if (address.length > 4096 || !URL.canParse(address)) throw new RequestError(400, 'Enter a public HTTPS link to a FIG file.')
  const url = new URL(address)
  if (url.protocol !== 'https:' || url.port || url.username || url.password || isIP(url.hostname) ||
    url.hostname.startsWith('[') || !url.hostname.includes('.') || url.hostname.endsWith('.'))
    throw new RequestError(400, 'Use a public HTTPS link without credentials or a custom port.')
  const unavailable = () => new RequestError(502, 'Could not download the file. Use a direct, public HTTPS link.')
  const { address: ip } = await lookup(url.hostname, { family: 4 }).catch(() => { throw unavailable() })
  if (ipaddr.parse(ip).range() !== 'unicast' || ip === '168.63.129.16')
    throw new RequestError(400, 'Use a public HTTPS link.')
  return new Promise<Response>((resolve, reject) => {
    get(url, {
      agent: false, family: 4, signal: AbortSignal.timeout(15_000),
      lookup: (_host, _options, done) => done(null, ip, 4),
    }, response => {
      const chunks: Buffer[] = []
      let size = 0
      response.on('error', () => reject(unavailable()))
      if (response.statusCode !== 200) {
        reject(unavailable())
        response.destroy()
        return
      }
      response.on('data', (chunk: Buffer) => {
        size += chunk.length
        if (size > limit) {
          reject(new RequestError(413, 'File exceeds 8 MiB.'))
          response.destroy()
        } else chunks.push(chunk)
      })
      response.on('end', () => {
        const data = Buffer.concat(chunks)
        if (data.toString('hex', 0, 4) !== '504b0304') {
          reject(new RequestError(400, 'This link did not return a FIG file.'))
          return
        }
        resolve(new Response(data, { headers: { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' } }))
      })
    }).on('error', () => reject(unavailable()))
  })
}

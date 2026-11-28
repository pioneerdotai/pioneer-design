import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { createAppServerContext } from '@pioneercompany/app-sdk/server'

const development = import.meta.env.DEV
const developmentCredential = resolve('credential.json')
const bootstrapPath = process.env.PIONEER_BOOTSTRAP ??
  (development && existsSync(developmentCredential) ? developmentCredential : undefined)
const local = development && !bootstrapPath
const appData = development ? resolve(process.env.APP_DATA || '.data') : undefined
let context: ReturnType<typeof createAppServerContext> | undefined

export class RequestError extends Error {
  constructor(readonly status: number, message: string) { super(message) }
}

const sdkHeaders = (headers: Headers) => ({ get: (name: string) => headers.get(name) ?? undefined })

export async function authenticateService(headers: Headers) {
  if (local) return appData!
  try {
    const app = await (context ??= createAppServerContext({ bootstrapPath, appData }))
    app.authenticateServiceRequest(sdkHeaders(headers))
    return app.appData
  } catch { throw new RequestError(401, 'Pioneer authorization required.') }
}

export async function authenticateUser(request: Request) {
  const { headers } = request
  const directory = await authenticateService(headers)
  if (local) {
    const origin = headers.get('origin')
    const expected = new URL(request.url)
    if (expected.protocol === 'ws:') expected.protocol = 'http:'
    if (expected.protocol === 'wss:') expected.protocol = 'https:'
    if (origin && origin !== expected.origin) throw new RequestError(403, 'Invalid origin.')
    return { directory, userId: 'development', name: 'Local user', agentId: undefined }
  }

  try {
    const { user } = (await context!).authenticateRequest(sdkHeaders(headers))
    return { directory, userId: user.id, name: 'Pioneer user', agentId: undefined }
  } catch { throw new RequestError(401, 'Pioneer user identity required.') }
}

export type Actor = { userId: string; name: string; agentId?: string }

export async function authenticateAgent(request: Request) {
  const user = await authenticateUser(request)
  const agentId = request.headers.get('pioneer-app-agent-id')
  if (!agentId || !/^[A-Za-z0-9_-]{1,128}$/.test(agentId)) {
    throw new RequestError(403, 'Pioneer agent identity required.')
  }
  return { ...user, name: 'Pioneer agent', agentId }
}

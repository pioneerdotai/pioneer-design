import { connectApp } from '@pioneercompany/app-sdk/client'

const connection = typeof window === 'undefined' ? undefined : connectApp()
export async function getAppClient() {
  const client = await connection
  if (!client) throw new Error('Browser required.')
  return client
}

export async function api(path: string, options?: RequestInit) {
  const client = await getAppClient()
  const result = await fetch(client.url('api/' + path), { ...options, credentials: 'same-origin', cache: 'no-store' })
  if (!result.ok) throw new Error((await result.json().catch(() => null))?.message ?? `Request failed (${result.status}).`)
  return result
}

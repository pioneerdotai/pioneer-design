export const limit = 8 * 1024 * 1024
export const maxTitleLength = 120
export const documentIdPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
export const pioneerUserIdPattern = /^[A-Za-z0-9]{21}$/

export interface DocumentInfo {
  id: string
  owner: string
  canPurge: boolean
  title: string
  revision: number
  hasContent: boolean
  starred: boolean
  updatedAt: string | null
  deletedAt: string | null
}

export type DocumentAction =
  | { action: 'rename'; title: string }
  | { action: 'star'; starred: boolean }
  | { action: 'duplicate' | 'trash' | 'restore' }

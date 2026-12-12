import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ICON_NAME } from '@open-pencil/scene-graph/icons'
import { z } from 'zod'
import { editorDefaults, zoomSpeeds } from '../../shared/editor-preferences'
import { withDocument } from '../collaboration/room'

export const iconPreferences = z.object({
  workspaceLayout: z.string().max(8192).nullable().optional(),
  zoomSpeed: z.literal(zoomSpeeds).optional(),
  showMinimap: z.boolean().optional(),
  snapping: z.object({ geometry: z.boolean(), objects: z.boolean(), pixelGrid: z.boolean() }).optional(),
  onlineFonts: z.boolean().optional(),
  fontProviders: z.object({
    google: z.boolean(), fontsource: z.boolean(), bunny: z.boolean(), fontshare: z.boolean(),
  }).optional(),
  recentIcons: z.array(z.string().max(160).regex(ICON_NAME)).max(24),
  layerLayout: z.string().max(8192).nullable(),
  lastIconSet: z.string().max(80).regex(/^[a-z0-9-]*$/),
})

export async function accessIconPreferences(directory: string, userId: string, patch?: Partial<z.infer<typeof iconPreferences>>) {
  const folder = join(directory, 'icon-preferences')
  const key = createHash('sha256').update(userId).digest('hex')
  const file = join(folder, key + '.json')
  return withDocument(file, async () => {
    const raw = await readFile(file, 'utf8').catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error
      return '{}'
    })
    const existing = iconPreferences.safeParse(JSON.parse(raw))
    const state = { ...editorDefaults, ...(existing.success ? existing.data : { recentIcons: [], lastIconSet: '', layerLayout: null }), ...patch }
    if (!patch) return state

    await mkdir(folder, { recursive: true, mode: 0o700 })
    const temporary = file + '.' + randomUUID()
    try {
      await writeFile(temporary, JSON.stringify(state), { mode: 0o600, flag: 'wx' })
      await rename(temporary, file)
    } finally {
      await unlink(temporary).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error
      })
    }
    return state
  })
}

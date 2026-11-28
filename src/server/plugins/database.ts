import { definePlugin } from 'nitro'
import { closeRooms } from '../collaboration/room'
import { closeDatabases } from '../db/database'

export default definePlugin((nitro) => {
  if (!import.meta.env.DEV) {
    process.prependOnceListener('SIGTERM', closeRooms)
    process.prependOnceListener('SIGINT', closeRooms)
  }
  nitro.hooks.hook('close', async () => {
    process.removeListener('SIGTERM', closeRooms)
    process.removeListener('SIGINT', closeRooms)
    closeRooms()
    await closeDatabases()
  })
})

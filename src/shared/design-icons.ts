import { createIconifyProvider } from '@open-pencil/core/icons'

const load = () => import('@iconify-json/lucide').then(({ icons }) => icons)
const prefix = 'lucide'

async function browse() {
  const set = await load()
  return Object.keys(set.icons).map((name) => `${prefix}:${name}`)
}

export const designIcons = createIconifyProvider({
  async fetchCollection(requested) {
    return requested === prefix ? load() : { prefix: requested, icons: {} }
  },
  async collections() {
    const total = (await browse()).length
    return [{ prefix, name: 'Lucide', total, category: 'General', license: 'ISC', multicolor: false }]
  },
  async collectionIcons(requested) {
    return requested === prefix ? browse() : []
  },
  async search(query, options) {
    const requested = options?.prefix
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
    const matches = !requested || requested === prefix
      ? (await browse()).filter((name) => terms.every((term) => name.slice(prefix.length + 1).includes(term)))
      : []
    return {
      icons: matches.slice(0, options?.limit ?? 64),
      total: matches.length,
      collections: { [prefix]: { name: 'Lucide', total: matches.length, category: 'General' } },
    }
  },
})

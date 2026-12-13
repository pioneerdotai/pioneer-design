import { expect, test } from 'bun:test'
import { createLibraryRevision } from '@open-pencil/core/library'
import { SceneGraph } from '@open-pencil/scene-graph'
import { decodeLibraryRevisionFile, encodeLibraryRevisionFile } from '../src/shared/library-file'
import { libraryHeadings, libraryVariableOptions } from '../src/components/libraries/model/assets'

async function library(libraryId: string) {
  const graph = new SceneGraph()
  graph.createNode('COMPONENT', graph.getPages()[0].id, { name: 'Button', componentKey: 'button' })
  const colors = graph.createCollection('Brand')
  graph.createVariable('Accent', 'COLOR', colors.id, { r: 1, g: 0, b: 0, a: 1 })
  const revision = await createLibraryRevision({ graph, libraryId, name: 'Kit' })
  return { libraryId, revision }
}

test('Stored library revisions round trip and must match the requested library and version', async () => {
  const { revision } = await library('a')
  const bytes = encodeLibraryRevisionFile(revision)
  const { libraryId, revisionId } = revision.manifest
  const read = await decodeLibraryRevisionFile(bytes, { libraryId, revisionId })
  expect(read.manifest.assets).toEqual(revision.manifest.assets)
  await expect(decodeLibraryRevisionFile(bytes, { libraryId: 'b', revisionId })).rejects.toThrow('identity mismatch')
  await expect(decodeLibraryRevisionFile(bytes, { libraryId, revisionId: 'old' })).rejects.toThrow('identity mismatch')
  await expect(decodeLibraryRevisionFile(bytes.slice(0, 18), { libraryId, revisionId })).rejects.toThrow('Invalid component')
})

test('A modified library cannot pass validation under the old revision', async () => {
  const { revision } = await library('a')
  const root = revision.manifest.assets.find(asset => asset.type === 'COMPONENT')!
  revision.graph.updateNode(root.sourceId, { width: 333 })
  await expect(decodeLibraryRevisionFile(encodeLibraryRevisionFile(revision), revision.manifest))
    .rejects.toThrow('content hash mismatch')
})

test('Identically named libraries keep separate headings and variable choices', async () => {
  const available = [await library('a'), await library('b')]
  const headings = libraryHeadings(available)
  expect(headings.get('a')).not.toBe(headings.get('b'))
  const options = libraryVariableOptions(new SceneGraph(), available, ['COLOR'])
  expect(options.map(item => item.name)).toEqual(['Accent', 'Accent'])
  expect(new Set(options.map(item => item.id)).size).toBe(2)
  expect(new Set(options.map(item => item.libraryName)).size).toBe(2)
})

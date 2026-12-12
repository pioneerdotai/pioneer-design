import '@open-pencil/core/runtime-assets/install'
import { exportFigFile, parseFigFile, setFigCanvasCompressor } from '@open-pencil/core/io/formats/fig'
import { SceneGraph } from '@open-pencil/scene-graph'
import { api } from './client-api'

setFigCanvasCompressor(async ({ schemaDeflated, kiwiData, compressionLevel = 3, figKiwiVersion = 101 }) => {
  const body = new Uint8Array(schemaDeflated.length + kiwiData.length)
  body.set(schemaDeflated)
  body.set(kiwiData, schemaDeflated.length)
  const response = await api(`compress?schema=${schemaDeflated.length}&version=${figKiwiVersion}&level=${compressionLevel}`, {
    method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body,
  })
  return new Uint8Array(await response.arrayBuffer())
})

export const openFig = (data: ArrayBuffer | null) => data ? parseFigFile(data) : new SceneGraph()
export const makeFig = (graph: SceneGraph, title: string) => exportFigFile(graph, { documentName: title })

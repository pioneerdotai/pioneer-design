import { BUILTIN_IO_FORMATS, IORegistry } from '@open-pencil/core/io'
import { pageResourceFetch, networkResourceFetch } from '@open-pencil/core/io/remote'
import { readFigFile, stopFigReaderWorker } from '@open-pencil/core/io/formats/fig'
import { designIcons } from '@/shared/design-icons'
import { limit, maxTitleLength, type DocumentInfo } from '@/shared/documents'
import { api } from './client-api'
import { makeFig } from './fig'

const readers = new IORegistry(BUILTIN_IO_FORMATS)

async function htmlDocument(file: File, name: string) {
  const [{ browserHTMLToDesignDocument }, { HTML_IMPORT_VIEWPORT, sceneGraphFromStyledHTML }] = await Promise.all([
    import('@open-pencil/dom-css/browser'), import('@open-pencil/core/io/formats/html/layers'),
  ])
  const viewport = HTML_IMPORT_VIEWPORT
  // Local HTML can include data URLs. Never request external assets on its behalf.
  const fetch = pageResourceFetch(networkResourceFetch(async () => Response.error()))
  const styled = await browserHTMLToDesignDocument(await file.text(), {
    compute: { layout: true, viewport }, fetch,
  })
  return sceneGraphFromStyledHTML(styled, { pageWindow: viewport, pageName: name })
}

export async function fromAddress(address: string) {
  const response = await api('remote-fig', { method: 'POST', body: address })
  const url = new URL(address)
  const leaf = url.pathname.split('/').pop()
  const name = leaf && /\.fig$/i.test(leaf) ? decodeURIComponent(leaf) : url.hostname + '.fig'
  return new File([await response.blob()], name)
}

export async function importDesign(file: File): Promise<DocumentInfo> {
  const name = file.name.replace(/\.(?:drawio\.)?[^.]+$/i, '').trim().slice(0, maxTitleLength)
  if (!name || !file.size) throw new Error('Select a non-empty design file with a name.')
  if (file.size > limit) throw new Error('File exceeds 8 MiB.')
  let body: Blob = file
  const reader = readers.findReader(file.name)
  if (reader?.id === 'fig') {
    if (!/\.fig$/i.test(file.name)) throw new Error('Select a FIG design file.')
    // Only validate the first page here. Send the original archive, including
    // every other page, to the server that initializes the shared scene.
    const graph = await readFigFile(file, { populate: 'first-page' })
    stopFigReaderWorker(graph)
  } else {
    const html = /\.(html?|xhtml)$/i.test(file.name)
    if (!reader && !html) throw new Error('Unsupported design format.')
    const graph = html
      ? await htmlDocument(file, name)
      : (await readers.readDocument({ name: file.name, data: new Uint8Array(await file.arrayBuffer()) }, { icons: designIcons })).graph
    body = new Blob([Uint8Array.from(await makeFig(graph, name))])
    if (body.size > limit) throw new Error('Converted design exceeds 8 MiB.')
  }
  return (await api('documents?' + new URLSearchParams({ title: name }), {
    method: 'POST', body, headers: { 'Content-Type': 'application/octet-stream' },
  })).json()
}

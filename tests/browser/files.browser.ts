import { readFile } from 'node:fs/promises'
import { crc32 } from 'node:zlib'
import { zipSync, strToU8 } from 'fflate'
import type { Page } from '@playwright/test'
import { canvas, downloadFig, expect, frame, test, waitForEditor } from './fixture'

const file = (name: string, content: string | Uint8Array, mimeType = 'application/octet-stream') =>
  ({ name, buffer: Buffer.from(typeof content === 'string' ? strToU8(content) : content), mimeType })
const html = '<div style="padding:12px;width:180px;background:#bae6fd"><p>Placed card</p></div>'
const svg = '<svg width="35" height="20"><rect width="35" height="20" fill="red"/></svg>'
const md = '# Tasks\n\n- Review\n- Ship\n\n| Task | Owner |\n| --- | --- |\n| QA | Alex |\n'
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
const title = (page: Page) => page.locator('header h1').first()

async function menu(page: Page, name: string) {
  await page.locator('nav').getByText('File', { exact: true }).click()
  await page.getByRole('menuitem', { name, exact: true }).click()
}

async function pick(page: Page, files: ReturnType<typeof file>[], action = 'Open…') {
  const chooser = page.waitForEvent('filechooser')
  await menu(page, action)
  await (await chooser).setFiles(files)
}

async function opened(page: Page, name: string) {
  await expect(title(page)).toHaveText(name, { timeout: 15000 })
  await waitForEditor(page)
}

async function back(page: Page, name: string) {
  await page.getByRole('button', { name: 'Back to designs' }).click()
  await page.getByRole('button', { name: 'Open ' + name, exact: true }).click()
  await opened(page, name)
}

async function scene(page: Page) {
  return page.evaluate(() => [...window.design.graph.getAllNodes()].map(({ name, type, text }) => ({ name, type, text })))
}

test('IO-01 Open several files, identify failures and keep the edited original', async ({ page, doc }) => {
  await page.evaluate(() => window.design.pasteText('Keep me', 0, 0))
  await pick(page, [file('One.md', md), file('Two.mmd', 'flowchart LR\n A --> B'),
    file('Bad.mmd', 'bad'), file('Broken.sketch', 'invalid')])
  const report = page.getByRole('dialog', { name: 'Import designs' })
  await expect(report.getByRole('alert')).toHaveCount(2)
  await expect(report).toContainText('Bad.mmd')
  await expect(report).toContainText('Broken.sketch')
  await expect(report.getByRole('button', { name: 'Open Two.mmd' })).toBeEnabled()
  await report.getByRole('button', { name: 'Open One.md' }).click()
  await opened(page, 'One')
  await back(page, 'Two')
  await doc.reopen()
  expect(await scene(page)).toContainEqual(expect.objectContaining({ text: 'Keep me' }))
})

test('IO-02 Reject files above 8 MiB, retain all pages in an in-limit FIG after an edit', async ({ page }) => {
  const name = await title(page).innerText()
  await pick(page, [file('Large.fig', Buffer.alloc(8 * 1024 * 1024 + 1))])
  await expect(page.getByRole('alert')).toContainText('8 MiB')
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(title(page)).toHaveText(name)
  await page.evaluate(() => {
    const ed = window.design
    const other = ed.graph.createNode('CANVAS', ed.graph.rootId, { name: 'Second' })
    ed.graph.createNode('RECTANGLE', other.id, { name: 'Retained', width: 40, height: 30 })
  })
  await pick(page, [file('Pages.fig', await readFile(await downloadFig(page)))])
  await opened(page, 'Pages')
  await page.keyboard.press('r')
  await canvas(page).click({ position: { x: 100, y: 100 } })
  await back(page, 'Pages')
  expect(await page.evaluate(() => {
    const { graph, state } = window.design
    return graph.getPages().map(p => [p.id === state.currentPageId, ...graph.getChildren(p.id).map(n => n.name)])
  })).toEqual([[true, expect.stringMatching(/Rectangle/)], [false, 'Retained']])
})

test('IO-03 Reject invalid URLs and open a public FIG response without replacing the original', async ({ page, doc }) => {
  await page.evaluate(() => window.design.pasteText('From file', 0, 0))
  const body = await readFile(await downloadFig(page))
  await menu(page, 'Open from URL…')
  const dialog = page.getByRole('dialog', { name: 'Open from URL' })
  const address = dialog.getByRole('textbox', { name: 'Address' })
  for (const url of ['bad address', 'https://127.0.0.1/local.fig']) {
    await address.fill(url)
    await address.press('Enter')
    await expect(dialog.getByRole('alert')).toContainText('public HTTPS')
  }
  await page.route('**/api/remote-fig', route => {
    expect(route.request().postData()).toBe('https://example.org/Remote.fig')
    return route.fulfill({ body, contentType: 'application/octet-stream' })
  })
  await address.fill('https://example.org/Remote.fig')
  await address.press('Enter')
  await opened(page, 'Remote')
  expect(await scene(page)).toContainEqual(expect.objectContaining({ text: 'From file' }))
  await doc.reopen()
  expect(await scene(page)).toContainEqual(expect.objectContaining({ text: 'From file' }))
})

test('IO-04 Open nested Pencil layers from the library and reopen their text', async ({ page }) => {
  const pen = { version: '2.8', children: [{ id: 'root', type: 'frame', name: 'Cover', width: 300, height: 160,
    children: [{ id: 'heading', type: 'text', name: 'Title', content: 'Paper plane', fontSize: 22, fill: '#334455' }] }] }
  await page.getByRole('button', { name: 'Back to designs' }).click()
  await page.locator('input[type=file]').setInputFiles(file('Book.pen', JSON.stringify(pen)))
  await opened(page, 'Book')
  await back(page, 'Book')
  expect(await page.evaluate(() => {
    const { graph, state } = window.design
    const cover = graph.getChildren(state.currentPageId).find(n => n.name === 'Cover')
    return cover && graph.getChildren(cover.id).map(n => n.text)
  })).toContain('Paper plane')
})

test('IO-05 Import two Sketch artboards on separate pages with bitmap fills', async ({ page }) => {
  const archive: Record<string, Uint8Array> = { 'meta.json': strToU8('{"version":140}'), 'images/pixel.png': png }
  const pages = ['North','South'].map(name => {
    const frame = { x: 0, y: 0, width: 160, height: 110 }
    const photo = { _class: 'bitmap', do_objectID: name + 'img', name: 'Pixel', frame, image: { _ref: 'images/pixel.png' } }
    const board = { _class: 'artboard', do_objectID: name + 'board', name: name + ' board', frame, layers: [photo] }
    archive['pages/' + name + '.json'] = strToU8(JSON.stringify({ _class: 'page', do_objectID: name, name, frame, layers: [board] }))
    return { _ref: 'pages/' + name }
  })
  archive['document.json'] = strToU8(JSON.stringify({ pages }))
  await pick(page, [file('Atlas.sketch', zipSync(archive))])
  await opened(page, 'Atlas')
  expect(await page.evaluate(() => {
    const { graph } = window.design
    return graph.getPages().map(page => {
      const board = graph.getChildren(page.id)[0]
      const photo = graph.getChildren(board.id)[0]
      return [page.name, board.name, board.width, graph.images.get(photo.fills[0].imageHash!)?.length]
    })
  })).toEqual(['North','South'].map(name => [name, name + ' board', 160, png.length]))
})

const diagram = '<mxfile><diagram name="Diagram"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>' +
  [2,3].map(id => `<mxCell id="${id}" parent="1" vertex="1" value="Box ${id}"><mxGeometry x="${id*200}" width="100" height="50" as="geometry"/></mxCell>`).join('') +
  '<mxCell id="4" parent="1" edge="1" source="2" target="3"><mxGeometry relative="1" as="geometry"/></mxCell></root></mxGraphModel></diagram></mxfile>'

function diagramPNG() {
  const data = Buffer.from('tEXtmxfile\0' + encodeURIComponent(diagram))
  const length = Buffer.alloc(4), checksum = Buffer.alloc(4)
  length.writeUInt32BE(data.length - 4)
  checksum.writeUInt32BE(crc32(data))
  return Buffer.concat([png.subarray(0,-12), length, data, checksum, png.subarray(-12)])
}

test('IO-06 Open draw.io XML, DIO, PNG and SVG as shapes with attached connectors', async ({ page }) => {
  for (const [i, ext] of ['drawio','dio','drawio.svg','drawio.png'].entries()) {
    const data = ext.endsWith('png') ? diagramPNG() : ext.endsWith('svg')
      ? '<svg content="' + diagram.replaceAll('"','&quot;').replaceAll('<','&lt;') + '"/>' : diagram
    await pick(page, [file('Flow' + i + '.' + ext, data)])
    await opened(page, 'Flow' + i)
    expect(await page.evaluate(() => {
      const { graph } = window.design
      const edge = [...graph.getAllNodes()].find(n => n.type === 'CONNECTOR')!
      return [edge.connectorStart, edge.connectorEnd].map(end => graph.getNode(end!.nodeId!)?.name)
    })).toEqual(['Box 2','Box 3'])
  }
})

async function editLabel(page: Page, text: string) {
  await page.keyboard.press('Enter')
  // The editor opens its text input on the next animation frame.
  await expect(page.locator('[data-canvas-text-input]')).toBeFocused()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type(text)
  await page.keyboard.press('Escape')
  expect(await scene(page)).toContainEqual(expect.objectContaining({ text }))
}

test('IO-07 Edit the label and position of an imported Mermaid node', async ({ page }) => {
  const name = 'Plan-' + test.info().repeatEachIndex
  await pick(page, [file(name + '.mermaid', 'flowchart LR\n A[Start] --> B[Finish]')])
  await opened(page, name)
  const x = await page.evaluate(() => {
    const ed = window.design
    const shape = [...ed.graph.getAllNodes()].find(n => n.name === 'Start' && n.type === 'SHAPE_WITH_TEXT')!
    ed.select([shape.id])
    return shape.x
  })
  await page.keyboard.press('ArrowRight')
  expect(await page.evaluate(() => window.design.getSelectedNode()?.x)).toBe(x + 1)
  await editLabel(page, 'Begin')
  await back(page, name)
  expect(await scene(page)).toContainEqual(expect.objectContaining({ text: 'Begin' }))
})

test('IO-08 Open HTML as editable layers with scripts disabled', async ({ page }) => {
  const name = 'Page-' + test.info().repeatEachIndex
  await pick(page, [file(name + '.xhtml', html + '<script>parent.document.title="ran"</script>')])
  await opened(page, name)
  expect(await page.title()).not.toBe('ran')
  await page.evaluate(() => {
    const ed = window.design
    ed.select([[...ed.graph.getAllNodes()].find(n => n.text === 'Placed card')!.id])
  })
  await editLabel(page, 'Updated')
  await back(page, name)
  expect(await scene(page)).toContainEqual(expect.objectContaining({ text: 'Updated' }))
})

test('IO-09 Open a Markdown heading, list and table as a spec', async ({ page }) => {
  await pick(page, [file('Notes.markdown', md)])
  await opened(page, 'Notes')
  await back(page, 'Notes')
  // OpenPencil 0.18 keeps ordinary GFM tables as raw Markdown blocks in a spec.
  expect(await page.evaluate(() => {
    const { graph, state } = window.design
    const spec = graph.getChildren(state.currentPageId).find(n => n.type === 'SPEC' && n.name === 'Notes')!
    return graph.getChildren(spec.id).map(n => [n.name, n.text])
  })).toEqual([
    ['Heading', 'Tasks'], ['List', 'Review\nShip'], ['Markdown', '| Task | Owner |\n| --- | --- |\n| QA | Alex |'],
  ])
})

test('IO-10 Place SVG, HTML, a PNG and a Markdown spec, then undo without changing documents', async ({ page }) => {
  const name = await title(page).innerText()
  await pick(page, [file('Logo.svg', svg, 'image/svg+xml'), file('Card.htm', html), file('Pixel.png', png, 'image/png'), file('Brief.md', md)], 'Place…')
  await expect.poll(() => scene(page)).toContainEqual(expect.objectContaining({ type: 'SPEC', name: 'Brief' }))
  const nodes = await scene(page)
  expect(nodes.map(n => n.name)).toEqual(expect.arrayContaining(['Logo','Pixel']))
  expect(nodes.map(n => n.text)).toContain('Placed card')
  await page.getByRole('button', { name: 'Undo your change' }).click()
  expect((await scene(page)).some(n => n.type === 'SPEC')).toBeFalsy()
  await expect(title(page)).toHaveText(name)
})

test('IO-11 Drop SVG and HTML as layers, preview tokens without applying, then open a dropped FIG', async ({ page }) => {
  const source = await readFile(await downloadFig(page))
  async function drop(name: string, data: string | Buffer) {
    await canvas(page).evaluate((el, { name, bytes }) => {
      const transfer = new DataTransfer()
      transfer.items.add(new File([new Uint8Array(bytes)], name))
      const { left, top } = el.getBoundingClientRect()
      const options = { bubbles: true, cancelable: true, clientX: left + 150, clientY: top + 120, dataTransfer: transfer }
      for (const action of ['dragover', 'drop']) el.dispatchEvent(new DragEvent(action, options))
    }, { name, bytes: [...Buffer.from(data)] })
    await frame(page)
  }
  await drop('Mark.svg', svg)
  await expect.poll(() => scene(page)).toContainEqual(expect.objectContaining({ name: 'Mark' }))
  await drop('Page.html', html)
  await expect.poll(() => scene(page)).toContainEqual(expect.objectContaining({ text: 'Placed card' }))
  await drop('Brand.tokens.json', JSON.stringify({ brand: { $type: 'color', $value: '#2563eb' } }))
  await expect(page.getByRole('dialog', { name: 'Import design tokens' })).toBeVisible()
  await page.keyboard.press('Escape')
  expect(await page.evaluate(() => window.design.graph.variables.size)).toBe(0)
  await drop('New.fig', source)
  await opened(page, 'New')
  expect((await scene(page)).some(n => n.name === 'Mark')).toBeFalsy()
})

import { readFile } from 'node:fs/promises'
import { unzipSync } from 'fflate'
import type { Frame, Page } from '@playwright/test'
import { expect, importFig, test, waitForEditor } from './fixture'

async function tiles(view: Page | Frame) {
  await view.evaluate(() => {
    const ed = window.design
    const ids = ['First', 'Second', 'Outside'].map((name, i) => ed.graph.createNode('RECTANGLE', ed.state.currentPageId, {
      x: 60 + 80 * i, y: 30 + 50 * i, width: 40, height: 30, name,
      fills: [{ type: 'SOLID', visible: true, opacity: 1, color: { r: 1 - i / 2, g: 0, b: i / 2, a: 1 } }],
    }).id)
    ed.select(ids.slice(0, 2))
    ed.requestRender()
  })
}

async function save(page: Page, action: () => Promise<void>) {
  const [file] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), action()])
  const path = await file.path()
  return { name: file.suggestedFilename(), data: await readFile(path), path }
}

function menuDownload(page: Page, view: Frame | Page, label: string, group = 'Export Selection') {
  return save(page, async () => {
    await view.locator('nav').getByText('File', { exact: true }).click()
    await view.getByRole('menuitem', { name: group }).hover()
    await view.getByRole('menuitem', { name: label }).click()
  })
}

test('EX-01 Export selection as PNG, SVG, PPTX, draw.io and FIG and use the PNG shortcut', async ({ page }) => {
  await tiles(page)
  const png = await menuDownload(page, page, 'PNG')
  expect(png.data.toString('hex', 0, 8)).toBe('89504e470d0a1a0a')
  const shortcut = await save(page, () => page.keyboard.press('ControlOrMeta+Shift+e'))
  expect(shortcut.data.equals(png.data)).toBe(true)
  const svg = await menuDownload(page, page, 'SVG')
  expect(svg.data.toString()).toContain('<svg')
  expect(svg.data.toString()).toContain('0 0 120 80')
  const pptx = await menuDownload(page, page, 'PPTX')
  expect(Object.keys(unzipSync(pptx.data))).toContain('ppt/slides/slide1.xml')
  const diagram = await menuDownload(page, page, 'draw.io')
  expect(diagram.data.toString()).toContain('<mxfile')
  const fig = await menuDownload(page, page, 'FIG')
  expect(Object.keys(unzipSync(fig.data))).toContain('canvas.fig')
  await importFig(page, fig.path)
  expect(await page.evaluate(() => window.design.graph.getChildren(window.design.state.currentPageId).map(n => n.name)))
    .toEqual(['First', 'Second'])
})

test('EX-02 Export two layers as one PNG with both positions and a transparent gap', async ({ page }) => {
  await tiles(page)
  const png = await menuDownload(page, page, 'PNG')
  expect(png.name).toMatch(/\.png$/)
  const pixels = await page.evaluate(async base64 => {
    const image = new Image()
    image.src = 'data:image/png;base64,' + base64
    await image.decode()
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(image, 0, 0)
    return [image.width, image.height, ...[[10, 10], [60, 40], [90, 60]].map(([x,y]) => ctx.getImageData(x,y,1,1).data[3])]
  }, png.data.toString('base64'))
  expect(pixels).toEqual([120, 80, 255, 0, 255])
})

// A browser frame with downloads enabled. Native App View and OS prompts are separate checks.
async function embedded(page: Page, sandbox = '') {
  const title = await page.locator('header h1').first().innerText()
  await page.route('**/host-fixture', route => route.fulfill({ contentType: 'text/html',
    body: '<iframe ' + sandbox + ' name="design" style="width:1490px;height:940px" src="/"></iframe>' }))
  await page.goto(new URL('/host-fixture', page.url()).href, { waitUntil: 'domcontentloaded' })
  await page.frameLocator('iframe').getByRole('button', { name: 'New design' }).waitFor({ timeout: 30000 })
  const view = page.frame({ name: 'design' })!
  await view.getByRole('button', { name: 'Open ' + title, exact: true }).click()
  await waitForEditor(view)
  await tiles(view)
  return view
}

test('EX-03 Download a full FIG and reopen it in an embedded browser view', async ({ page }) => {
  const view = await embedded(page)
  const fig = await menuDownload(page, view, 'FIG', 'Download as')
  await view.getByRole('button', { name: 'Back to designs' }).click()
  await view.locator('input[type=file]').setInputFiles({ name: 'Copy.fig', buffer: fig.data, mimeType: 'application/octet-stream' })
  await waitForEditor(view)
  expect(await view.evaluate(() => window.design.graph.getChildren(window.design.state.currentPageId).map(n => n.name)))
    .toEqual(['First', 'Second', 'Outside'])
})

test('EX-04 Save PNG, layer ZIP and design tokens ZIP in an embedded browser view', async ({ page }) => {
  const view = await embedded(page)
  const png = await menuDownload(page, view, 'PNG')
  expect(png.data.readUInt32BE(16)).toBe(120)
  await view.getByRole('button', { name: 'Add export', exact: true }).click()
  const archive = await save(page, () => view.getByTestId('export-button').click())
  expect(Object.keys(unzipSync(archive.data)).sort()).toEqual(['First@1x.png', 'Second@1x.png'])
  await view.evaluate(() => {
    const { graph } = window.design
    const collection = graph.createCollection('Brand')
    graph.createVariable('Accent', 'COLOR', collection.id, { r: 1, g: 0, b: 0, a: 1 })
  })
  await view.getByRole('button', { name: 'Variables', exact: true }).first().click()
  await view.getByTestId('variables-copy-stylesheet').click()
  const tokens = await save(page, () => view.getByTestId('variables-export-tokens').click())
  expect(tokens.name).toBe('Design tokens.zip')
  expect(Object.values(unzipSync(tokens.data)).some(data => new TextDecoder().decode(data).includes('Accent'))).toBe(true)
})

test('EX-04 Explain when the embedding frame blocks downloads', async ({ page }) => {
  const view = await embedded(page, 'sandbox="allow-same-origin allow-scripts allow-forms"')
  await view.locator('nav').getByText('File', { exact: true }).click()
  await view.getByRole('menuitem', { name: 'Export Selection' }).hover()
  await view.getByRole('menuitem', { name: 'PNG' }).click()
  await expect(view.getByText(/Downloads are blocked in this view/)).toBeVisible()
})

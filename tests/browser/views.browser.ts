import { type Page } from '@playwright/test'
import { canvas, choose, downloadFig, drag, expect, importFig, test, view } from './fixture'

async function zoomGesture(page: Page) {
  await canvas(page).hover({ position: { x: 230, y: 172 } })
  await page.keyboard.down('Control')
  await page.mouse.wheel(0, -6)
  await page.keyboard.up('Control')
  await expect.poll(() => page.evaluate(() => window.design.state.zoom)).toBeGreaterThan(1)
  return page.evaluate(() => window.design.state.zoom)
}

test('CV-06 Navigate by minimap and CV-07 edit in independently zoomed views', async ({ page }) => {
  await page.evaluate(() => {
    const { graph, state } = window.design
    for (const x of [0, 6000])
      graph.createNode('FRAME', state.currentPageId, { x, y: -120, width: 490, height: 240, name: 'Frame ' + x })
    window.design.requestRender()
  })
  const map = page.getByTestId('canvas-minimap')
  await expect(map).toBeVisible()
  const box = (await map.boundingBox())!
  await map.click({ position: { x: box.width - 13, y: box.height / 2 } })
  await expect.poll(() => page.evaluate(() => window.design.state.panX)).toBeLessThan(-4500)
  await view(page, /Minimap/i)
  await expect(map).toHaveCount(0)
  await view(page, /Split right/i)
  const panes = page.getByTestId('canvas-element')
  await expect(panes).toHaveCount(2)
  await canvas(page).click({ position: { x: 180, y: 180 } })
  await zoomGesture(page)
  const zoom = () => page.evaluate(() => ['pane-1', 'pane-2'].map(id => window.design.getPaneView(id)?.zoom))
  const [first, second] = await zoom()
  expect(first).toBeGreaterThan(1)
  expect(second).toBe(1)
  await page.keyboard.press('r')
  const area = (await canvas(page).boundingBox())!
  await drag(page, area.x + 210, area.y + 250, 95, 73)
  const layer = await page.evaluate(() => window.design.getSelectedNode()?.id)
  expect(layer).toBeTruthy()
  await panes.last().click({ position: { x: 50, y: 100 } })
  expect(await zoom()).toEqual([first, second])
  expect(await page.evaluate(id => window.design.graph.getNode(id!)?.type, layer)).toBe('RECTANGLE')
  await view(page, /Split down/i)
  await expect(panes).toHaveCount(3)
  await view(page, /Close view/i)
  await view(page, /Close view/i)
  await expect(panes).toHaveCount(1)
  await expect(canvas(page)).toBeVisible()
})

test('CV-09 Snapping, CV-10 zoom speed and CV-11 panel layout survive reopening', async ({ page, doc }) => {
  const panel = page.getByLabel('Resize navigation')
  const box = (await panel.boundingBox())!
  const before = (await canvas(page).boundingBox())!.x
  await drag(page, box.x + box.width / 2, box.y + 20, 60, 0)
  const moved = (await canvas(page).boundingBox())!.x
  expect(moved).toBeGreaterThan(before + 40)
  const speeds = []
  for (const speed of [0.25, 2]) {
    await view(page, /Editing/i)
    if (speed === 0.25) await page.getByTestId('settings-snap-objects').click()
    await choose(page, page.getByTestId('settings-zoom-speed'), speed + '×')
    await page.keyboard.press('Escape')
    await expect.poll(() => page.evaluate(async () => (await (await fetch('/api/icon-preferences')).json()).zoomSpeed)).toBe(speed)
    await doc.reopen()
    expect(Math.abs((await canvas(page).boundingBox())!.x - moved)).toBeLessThan(1)
    expect(await page.evaluate(() => window.design.state.snappingPreferences))
      .toEqual({ geometry: true, objects: false, pixelGrid: true })
    speeds.push(await zoomGesture(page))
  }
  expect(speeds[1]).toBeGreaterThan(speeds[0])
})

test('CV-12 Keep the loading screen through sync, fit a large FIG and switch pages', async ({ page }) => {
  await page.evaluate(() => {
    const { graph, state } = window.design
    for (let i = 0; i < 1024; i++) {
      graph.createNode('RECTANGLE', state.currentPageId, {
        name: 'Item ' + i, x: i % 32 * 170, y: Math.floor(i / 32) * 90, width: 120, height: 78,
      })
    }
    window.design.requestRender()
  })
  const file = await downloadFig(page)
  // Hold the real initial collaboration message until the loading screen is visible.
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  await page.routeWebSocket(/collaboration/, socket => {
    const server = socket.connectToServer()
    server.onMessage(async message => {
      await gate
      socket.send(message)
    })
  })
  const loading = page.getByTestId('canvas-preparation')
  const check = loading.waitFor({ state: 'visible', timeout: 25_000 }).finally(release)
  await Promise.all([check, importFig(page, file)])
  const initial = await page.evaluate(() => window.design.state.currentPageId)
  expect(await page.evaluate(() => window.design.graph.getChildren(window.design.state.currentPageId).length)).toBe(1024)
  expect(await page.evaluate(() => window.design.state.zoom)).toBeLessThan(0.2)
  await page.getByTestId('pages-add').click()
  await expect.poll(() => page.evaluate(() => window.design.state.currentPageId)).not.toBe(initial)
  await page.getByTestId('pages-row').first().click()
  await expect.poll(() => page.evaluate(() => window.design.state.currentPageId)).toBe(initial)
  await expect(loading).toHaveCount(0)
})

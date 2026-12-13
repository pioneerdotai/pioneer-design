import { readFile } from 'node:fs/promises'
import { unzipSync } from 'fflate'
import type { Page } from '@playwright/test'
import { canvas, drag, expect, frame, test, view } from './fixture'

async function menu(page: Page, label: string) {
  await page.locator('nav').getByText(label, { exact: true }).click()
}
async function rectangles(page: Page) {
  await page.evaluate(() => {
    const ed = window.design
    ed.select([0, 1, 2].map(index => ed.graph.createNode('RECTANGLE', ed.state.currentPageId,
      { name: 'Tile ' + index, x: index * 80, y: index * 60, width: 50, height: 40, fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }] }).id))
    ed.requestRender()
  })
}

test('UX-01 Search, export a PNG and dismiss the command palette, UX-02 find and revisit pages', async ({ page }) => {
  await rectangles(page)
  const search = page.getByRole('searchbox', { name: 'Search commands' })
  const open = async () => {
    await expect(search).toBeHidden()
    await expect(page.getByTestId("canvas-preparation")).toHaveCount(0)
    await frame(page)
    await page.keyboard.press('ControlOrMeta+k')
    await expect(search).toBeFocused()
  }
  await open()
  await search.fill('export')
  await expect(page.getByRole('option', { name: /Export selection as PNG/i })).toBeVisible()
  const download = page.waitForEvent('download')
  await search.press('Enter')
  const file = await download
  expect(file.suggestedFilename()).toMatch(/\.zip$/i)
  const files = Object.values(unzipSync(await readFile(await file.path())))
  expect(files).toHaveLength(3)
  for (const png of files) expect(Array.from(png.slice(0, 4))).toEqual([137, 80, 78, 71])
  const initial = await page.evaluate(() => {
    const ed = window.design
    const id = ed.state.currentPageId
    for (let i = 0; i < 30; i++) ed.graph.createNode('CANVAS', ed.graph.rootId, { name: 'Screen ' + i })
    ed.requestRender()
    return id
  })
  await open()
  await search.fill('een 28')
  await search.press('Enter')
  const current = () => page.evaluate(() => window.design.state.currentPageId)
  await expect.poll(current).not.toBe(initial)
  await open()
  await expect(page.getByRole('option').first()).toContainText('Recent pages')
  await search.press('Enter')
  await expect.poll(current).toBe(initial)
  await open()
  await search.press('Escape')
  await expect(search).toBeHidden()
})

test('UX-03 Rename three layers in one undo step, UX-04 Object commands and UX-05 Arrange layouts', async ({ page }) => {
  await rectangles(page)
  await page.keyboard.press('ControlOrMeta+r')
  const inputs = page.getByRole('dialog').locator('input')
  await inputs.first().fill('Tile')
  await inputs.nth(1).fill('Card')
  await inputs.nth(1).press('Enter')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const names = () => page.evaluate(() => window.design.getSelectedNodes().map(item => item.name).sort())
  await expect.poll(names).toEqual(['Card 0','Card 1','Card 2'])
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(names).toEqual(['Tile 0','Tile 1','Tile 2'])
  await menu(page, 'Arrange')
  const command = (name: RegExp) => page.getByRole('menuitem', { name }).first()
  await expect(command(/tidy up/i)).toBeEnabled()
  await command(/auto arrange/i).hover()
  for (const label of [/pack/i,/flow/i,/tree/i,/radial/i,/network/i]) await expect(command(label)).toBeVisible()
  await command(/radial/i).click()
  await expect.poll(() => page.evaluate(() => window.design.getSelectedNodes().map(n => n.x))).not.toEqual([0,80,160])
  await menu(page, 'Object')
  for (const label of [/section/i,/mask/i,/outline/i,/slot/i,/send to back/i]) await expect(command(label)).toBeVisible()
  await command(/frame selection/i).click()
  await expect.poll(() => page.evaluate(() => window.design.getSelectedNode()?.type)).toBe('FRAME')
})

test('UX-06 Text formatting and links, UX-07 View shortcuts leave input alone', async ({ page }) => {
  await page.evaluate(() => window.design.pasteText('New feature', 0, 0, []))
  for (const name of [/bold/i,/italic/i,/underline/i,/add link/i]) {
    await menu(page, 'Text')
    await page.getByRole('menuitem', { name }).click()
  }
  const link = page.locator('[data-property=text-link]')
  await link.fill('https://example.com/')
  await link.press('Shift+r')
  await link.press('Enter')
  expect(await page.evaluate(() => window.design.state.showRulers)).toBe(true)
  expect(await page.evaluate(() => window.design.getSelectedNode())).toMatchObject({ fontWeight: 700, italic: true, textDecoration: 'UNDERLINE' })
  await canvas(page).click({ position: { x: 50, y: 150 } })
  await page.keyboard.press('Shift+r')
  await expect.poll(() => page.evaluate(() => window.design.state.showRulers)).toBe(false)
  await view(page, /pixel grid/i)
  await expect.poll(() => page.evaluate(() => window.design.state.showPixelGrid)).toBe(false)
  await view(page, /^Variables/)
  await expect(page.getByTestId('variables-dialog')).toBeVisible()
})

async function customize(page: Page) {
  await page.getByTestId('toolbar').click({ button: 'right' })
  await page.getByRole('menuitem', { name: /Customize toolbar/i }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
}
test('UX-08 Hide, group, reorder, reopen and reset tools, UX-09 move the dock on both axes', async ({ page, doc }) => {
  const toolbar = page.getByTestId('toolbar')
  const dock = toolbar.locator('..')
  async function set(name: RegExp, axis = 0) {
    await toolbar.click({ button: 'right' })
    await page.getByRole('group', { name: axis ? 'Alignment' : 'Position', exact: true }).getByRole('menuitemradio', { name }).click()
  }
  await set(/^left$/i)
  await set(/^bottom$/i, 1)
  await expect(dock).toHaveAttribute('data-side', 'left')
  await expect(dock).toHaveAttribute('data-align', 'end')
  await customize(page)
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('switch', { name: 'Show Pen', exact: true }).click()
  await dialog.getByRole('button', { name: 'Reorder Text' }).press('ArrowUp')
  const source = dialog.locator('[data-entry="SPEC"]')
  const target = dialog.locator('[data-entry="HAND"]')
  await target.scrollIntoViewIfNeeded()
  await source.dragTo(target, { steps: 16 })
  await expect(source.locator('..').locator('[data-entry="HAND"]')).toBeVisible()
  await dialog.getByText('Done').click()
  await expect.poll(() => page.evaluate(async () => (await (await fetch('/api/icon-preferences')).json()).toolbarLayout?.groups))
    .toContainEqual(['HAND','SPEC'])
  await doc.reopen()
  await expect(dock).toHaveAttribute('data-align','end')
  await expect(page.getByTestId('toolbar-tool-pen')).toHaveCount(0)
  await set(/^top$/i)
  await set(/^center$/i, 1)
  await expect(dock).toHaveAttribute('data-side', 'top')
  await customize(page)
  await page.getByTestId('toolbar-reset').click()
  await dialog.getByText('Done').click()
  await expect(dock).toHaveAttribute('data-side','bottom')
  await expect(page.getByTestId('toolbar-tool-pen')).toBeVisible()
})

test('UX-10 Draw a sticky note, shape and connector, UX-11 show quick actions for each selection', async ({ page }) => {
  await customize(page)
  for (const id of ['STICKY','SHAPE_WITH_TEXT','CONNECTOR']) {
    await page.locator('[data-entry="' + id + '"]').getByRole('switch').click()
  }
  await page.getByRole('dialog').getByText('Done').click()
  const area = (await canvas(page).boundingBox())!
  const quick = page.getByTestId('selection-toolbar')
  const pick = async (name: string) => page.getByTestId('toolbar-tool-' + name).click()
  await pick('sticky')
  await canvas(page).click({ position: { x: 220, y: 240 } })
  await page.keyboard.type('Idea')
  await page.keyboard.press('Escape')
  await expect(quick).toHaveAttribute('data-kind', 'sticky')
  await pick('shape_with_text')
  await page.getByRole('option', { name: 'Cylinder', exact: true }).click()
  await drag(page,area.x+550,area.y+220,145,110)
  await page.keyboard.press('Escape')
  await pick('connector')
  await drag(page,area.x+240,area.y+260,365,0)
  await frame(page)
  await page.keyboard.press('Escape')
  await page.getByRole('treeitem', { name: /Connector line/ }).click()
  await expect(quick).toHaveAttribute('data-kind', 'connector')
  expect(await page.evaluate(() => window.design.graph.getChildren(window.design.state.currentPageId).map(n => n.type)))
    .toEqual(expect.arrayContaining(['CONNECTOR','STICKY','SHAPE_WITH_TEXT']))
  expect(await page.evaluate(() => {
    const ed = window.design
    const line = ed.getSelectedNode()!
    return [line.connectorStart, line.connectorEnd].map(endpoint => endpoint?.nodeId && ed.graph.getNode(endpoint.nodeId)?.type)
  })).toEqual(['STICKY', 'SHAPE_WITH_TEXT'])
  await page.keyboard.press('Shift+s')
  await drag(page,area.x+120,area.y+500,300,160)
  await expect(quick).toHaveAttribute('data-kind','section')
})

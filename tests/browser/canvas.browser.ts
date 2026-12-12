import { canvas, expect, number, test, view } from './fixture'

test('CV-01 Rename on the canvas, then CV-08 move a layer with the UI hidden', async ({ page }) => {
  await page.evaluate(() => {
    const { state, graph } = window.design
    Object.assign(state, { panX: 0, panY: 0, zoom: 1 })
    const types = ['FRAME', 'COMPONENT', 'SECTION'] as const
    types.forEach((type, index) => graph.createNode(type, state.currentPageId, {
      id: type, name: 'Original', x: 120, y: 160 + 240 * index, width: 190, height: 110,
      fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1, a: 1 }, visible: true, opacity: 1 }],
    }))
    window.design.requestRender()
  })
  const name = page.getByRole('textbox', { name: 'Layer name' })
  for (const [type, x, y] of [['FRAME', 126, 147], ['COMPONENT', 144, 388], ['SECTION', 128, 622]] as const) {
    const position = { x, y }
    await canvas(page).hover({ position })
    await canvas(page).dblclick({ position })
    await name.fill('New ' + type)
    await name.press('Enter')
    await expect.poll(() => page.evaluate(() => window.design.getSelectedNode()?.name)).toBe('New ' + type)
    await canvas(page).dblclick({ position })
    await name.fill('Discard')
    await name.press('Escape')
    await expect(name).toBeHidden()
    expect(await page.evaluate(id => window.design.graph.getNode(id)?.name, type)).toBe('New ' + type)
  }
  await view(page, /Toggle UI/i)
  await expect(page.locator('nav')).toHaveCount(0)
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => page.evaluate(() => window.design.getSelectedNode()?.x)).toBe(121)
  await page.keyboard.press('ControlOrMeta+Backslash')
  await expect(page.locator('nav')).toBeVisible()
  expect(await page.evaluate(() => window.design.getSelectedNode()?.id)).toBe('SECTION')
})

test('CV-02 Auto Layout numeric editor follows its handle and saves padding', async ({ page }) => {
  await page.evaluate(() => {
    const ed = window.design
    Object.assign(ed.state, { panX: 0, panY: 0, zoom: 1 })
    const frame = ed.graph.createNode('FRAME', ed.state.currentPageId, {
      name: 'Auto', x: 160, y: 420, width: 280, height: 160, layoutMode: 'VERTICAL',
      itemSpacing: 8, paddingTop: 20, paddingLeft: 20, paddingRight: 20, paddingBottom: 20,
    })
    for (const y of [440, 488]) ed.graph.createNode('RECTANGLE', frame.id, { x: 180, y, width: 120, height: 40 })
    ed.runLayoutForNode(frame.id)
    ed.select([frame.id])
    ed.requestRender()
  })
  const position = { x: 300, y: 430 }
  await canvas(page).hover({ position })
  await canvas(page).dblclick({ position })
  const field = page.getByTestId('auto-layout-value-input')
  await expect(field).toHaveAttribute('aria-valuenow', '20')
  await field.hover()
  const before = (await field.boundingBox())!
  await page.evaluate(() => window.design.pan(45, 0))
  await expect.poll(async () => Math.abs((await field.boundingBox())!.x - before.x - 45)).toBeLessThanOrEqual(1)
  await number(page, field, 33)
  await expect.poll(() => page.evaluate(() => window.design.getSelectedNode()?.paddingTop)).toBe(33)
})

test('CV-03 Eyedropper samples the center pixel and CV-05 Remove guide keeps the layer', async ({ page }) => {
  await page.evaluate(() => {
    const ed = window.design
    Object.assign(ed.state, { panX: 0, panY: 0, zoom: 1 })
    for (const r of [0, 1]) {
      ed.graph.createNode('RECTANGLE', ed.state.currentPageId, {
        id: r ? 'red' : 'blue', x: 350 - r * 160, y: 150, width: 160, height: 150,
        fills: [{ type: 'SOLID', color: { r, g: 0, b: 1 - r, a: 1 }, visible: true, opacity: 1 }],
      })
    }
    ed.select(['blue'])
    ed.requestRender()
  })
  await page.keyboard.press('i')
  const sample = page.getByTestId('eyedropper-loupe-value')
  await canvas(page).hover({ position: { x: 354, y: 180 } })
  await expect(sample).toHaveText('0000FF')
  await canvas(page).hover({ position: { x: 346, y: 180 } })
  await expect(sample).toHaveText('FF0000')
  await canvas(page).click({ position: { x: 346, y: 180 } })
  await expect.poll(() => page.evaluate(() => window.design.graph.getNode('blue')?.fills[0].color.r)).toBe(1)
  await page.evaluate(() => window.design.addGuide(window.design.state.currentPageId, 'x', 445))
  await canvas(page).click({ position: { x: 445, y: 245 }, button: 'right' })
  await page.getByTestId('context-remove-guide').click()
  expect(await page.evaluate(() => window.design.graph.getNode(window.design.state.currentPageId)?.guides)).toEqual([])
  expect(await page.evaluate(() => window.design.graph.getNode('blue')?.type)).toBe('RECTANGLE')
})

test('CV-04 Right-click selects the group, another layer, then the empty canvas', async ({ page }) => {
  await page.evaluate(() => {
    const { state, graph } = window.design
    Object.assign(state, { panX: 0, panY: 0, zoom: 1 })
    const group = graph.createNode('GROUP', state.currentPageId, { id: 'group', x: 140, y: 160, width: 180, height: 150 })
    for (const nested of [true, false]) {
      graph.createNode('RECTANGLE', nested ? group.id : state.currentPageId, {
        id: nested ? 'child' : 'other', x: nested ? 0 : 430, y: nested ? 0 : 160, width: 180, height: 150,
        fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }],
      })
    }
    window.design.select(['other'])
    window.design.requestRender()
  })
  for (const [x, selection] of [[200, ['group']], [450, ['other']], [701, []]] as const) {
    await canvas(page).click({ position: { x, y: 213 }, button: 'right' })
    await expect(page.getByRole('menu').first()).toBeVisible()
    expect(await page.evaluate(() => [...window.design.state.selectedIds])).toEqual(selection)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('menu')).toHaveCount(0)
  }
})

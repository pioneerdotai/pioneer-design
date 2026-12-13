import { canvas, expect, field, frame, test } from './fixture'

test('AS-01 Search, grid and list, AS-02 variant conflicts, AS-04 preview, insert and locate the main component', async ({ page }) => {
  const id = await page.evaluate(() => {
    const ed = window.design
    const set = ed.graph.createNode('COMPONENT_SET', ed.state.currentPageId, {
      name: 'Button', symbolDescription: 'Checkout action',
      symbolLinks: [{ uri: 'https://example.com/docs', displayName: 'Button docs' }],
      componentPropertyDefinitions: [
        { id: 'size', type: 'VARIANT', name: 'Size', variantOptions: ['S','M'], defaultValue: 'S' },
        { id: 'tone', type: 'VARIANT', name: 'Tone', variantOptions: ['Red','Blue'], defaultValue: 'Red' },
      ],
    })
    for (const Size of ['S','M','M']) {
      ed.graph.createNode('COMPONENT', set.id, {
        name: 'Size=' + Size + ', Tone=Red', componentPropertyValues: { Size, Tone: 'Red' },
        fills: [{ type: 'SOLID', visible: true, opacity: 1, color: { r: 1, g: 0, b: 0, a: 1 } }],
      })
    }
    ed.graph.createNode('COMPONENT', ed.state.currentPageId, { name: 'Card' })
    ed.requestRender()
    return set.id
  })
  await page.getByTestId('left-panel-assets-tab').click()
  await page.getByTestId('assets-search').fill('utt')
  const item = page.getByTestId('asset-item')
  await expect(item).toHaveCount(1)
  await page.getByRole('button', { name: 'List view' }).click()
  await expect(item.getByTestId('asset-variant-summary')).toContainText(/Size.*Tone|Tone.*Size/)
  await expect(item.getByTestId('asset-variant-conflict')).toContainText('Duplicate variant values')
  await page.getByRole('button', { name: 'Grid view' }).click()
  await item.click()
  await expect(page.getByTestId('asset-details-preview-image')).toBeVisible()
  await expect(page.getByTestId('asset-details-description')).toContainText('Checkout action')
  await expect(page.getByTestId('asset-details-docs')).toBeVisible()
  await page.getByTestId('asset-details-insert').click()
  await expect.poll(() => page.evaluate(() => window.design.getSelectedNode()?.type)).toBe('INSTANCE')
  await page.getByTestId('left-panel-assets-tab').click()
  await page.locator('[data-asset-id="' + id + '"]').click({ button: 'right' })
  await page.getByTestId('asset-context-go-to-main').click()
  await expect.poll(() => page.evaluate(() => window.design.getSelectedNode()?.id)).toBe(id)
})

test('AS-03 Drop into a nested frame at 150% zoom', async ({ page }) => {
  const target = await page.evaluate(() => {
    const ed = window.design
    const parent = ed.createShape('FRAME', -200, -200, 400, 400)
    const child = ed.createShape('FRAME', 80, 80, 240, 240, parent)
    ed.graph.createNode('COMPONENT', ed.state.currentPageId, { name: 'Card', x: 2000, width: 80, height: 40 })
    ed.state.zoom = 1.5
    ed.select([])
    ed.requestRender()
    return { child, x: ed.state.panX, y: ed.state.panY }
  })
  await page.getByTestId('left-panel-assets-tab').click()
  await page.getByTestId('asset-item').dragTo(canvas(page), { targetPosition: { x: target.x + 30, y: target.y + 15 } })
  await expect.poll(() => page.evaluate(() => window.design.getSelectedNode()?.parentId)).toBe(target.child)
  const node = await page.evaluate(() => window.design.getSelectedNode()!)
  expect(node.type).toBe('INSTANCE')
  expect(Math.abs(node.x - 100)).toBeLessThan(1)
  expect(Math.abs(node.y - 110)).toBeLessThan(1)
})

test('AS-05 Change only a shared component property, AS-06 show and detach an instance swap binding', async ({ page }) => {
  const nested = await page.evaluate(() => {
    const ed = window.design
    const g = ed.graph
    const group = ed.state.currentPageId
    const mains = [0,1].map(i => {
      const component = g.createNode('COMPONENT', group, { name: 'Card ' + i, componentPropertyDefinitions: [
        { id: 'visible' + i, name: 'Preview', type: 'BOOLEAN', defaultValue: 'true' },
        { id: 'other' + i, name: 'Other ' + i, type: 'BOOLEAN', defaultValue: 'true' },
      ] })
      return component.id
    })
    const ids = [...mains, mains[0]].map(id => g.createInstance(id, group)!.id)
    const button = g.createNode('COMPONENT', group, { name: 'Button' })
    const icon = g.createNode('COMPONENT', group, { name: 'Icon' })
    const instance = g.createInstance(icon.id, button.id)!
    ed.exposeComponentProperty(instance.id, 'INSTANCE_SWAP', 'Leading icon')
    ed.select(ids)
    ed.requestRender()
    return { id: instance.id, ids }
  })
  await expect(page.getByRole('heading', { name: '3 selected' })).toBeVisible()
  await expect(page.getByRole('switch', { name: 'Preview' })).toHaveCount(0)
  await page.evaluate(ids => window.design.select([ids[0], ids[2]]), nested.ids)
  await page.getByRole('switch', { name: 'Preview' }).click()
  await expect.poll(() => page.evaluate(() => window.design.getSelectedNodes().map(n =>
    window.design.getInstanceComponentPropertyDefinitions(n.id).map(def => window.design.getInstanceComponentPropertyValue(n.id, def)))))
    .toEqual([['false','true'],['false','true']])
  await page.evaluate(id => window.design.select([id]), nested.id)
  const chip = page.locator('[data-property-bound=INSTANCE_SWAP]')
  await expect(chip).toHaveText('Leading icon')
  await chip.click()
  await page.getByRole('menuitem', { name: /detach|unbind/i }).click()
  await expect(chip).toHaveCount(0)
})

test('AS-07 Retain the inspector while clearing a picker and pending input between layers', async ({ page }) => {
  await page.evaluate(() => {
    const ed = window.design
    const a = ed.createShape('RECTANGLE', -200, -100, 120, 70)
    const b = ed.createShape('RECTANGLE', 100, 100, 120, 70)
    ed.graph.updateNode(a, { name: 'Alpha' })
    ed.graph.updateNode(b, { name: 'Beta', opacity: 0.42 })
    ed.select([a])
    ed.requestRender()
  })
  const panel = page.getByTestId('design-panel-single')
  const handle = await panel.elementHandle()
  await page.getByTestId('fill-picker-swatch').first().click()
  const picker = page.getByTestId('fill-picker-tab-mesh')
  await expect(picker).toBeVisible()
  const beta = page.getByRole('treeitem', { name: /Beta/ })
  await beta.click()
  await expect(picker).toBeHidden()
  await expect(panel).toContainText('Beta')
  const opacity = field(page, 'opacity').first()
  await opacity.locator('[data-slot=number]').dblclick()
  await opacity.locator('input').fill('61')
  await expect(opacity.locator('input')).toBeFocused()
  await canvas(page).click({ position: { x: 80, y: 120 } })
  await expect(panel).toBeHidden()
  const start = Date.now()
  await page.getByRole('treeitem', { name: /Alpha/ }).click()
  await frame(page)
  await expect(panel).toContainText('Alpha')
  expect(Date.now() - start).toBeLessThan(3000)
  expect(await panel.evaluate((element, old) => element === old, handle)).toBe(true)
  expect(await page.evaluate(() => window.design.getSelectedNode()?.opacity)).toBe(1)
})

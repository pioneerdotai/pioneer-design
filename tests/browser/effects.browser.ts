import { stat } from 'node:fs/promises'
import type { Page } from '@playwright/test'
import { meshOfPaint } from '@open-pencil/scene-graph/mesh'
import { shaderOfEffect, shaderOfPaint } from '@open-pencil/scene-graph/shaders'
import { canvas, choose, downloadFig, drag, expect, field, frame, importFig, test } from './fixture'

async function rectangle(page: Page, select = true) {
  await page.evaluate(selected => {
    const ed = window.design
    const layer = ed.graph.createNode('RECTANGLE', ed.state.currentPageId, {
      name: 'Sample', x: -140, y: -110, width: 280, height: 220,
      fills: [{ type: 'SOLID', color: { r: 0.2, g: 0.4, b: 0.6, a: 1 }, visible: true, opacity: 1 }],
    })
    if (selected) ed.select([layer.id])
    ed.requestRender()
  }, select)
}

async function center(page: Page) {
  const { x, y } = (await canvas(page).boundingBox())!
  const [dx, dy] = await page.evaluate(() => [window.design.state.panX, window.design.state.panY])
  return { x: x + dx, y: y + dy }
}

test('FX-01 Edit and undo a mesh color, FX-02 select a point and mirror its handles', async ({ page }) => {
  await rectangle(page)
  await page.getByTestId('fill-picker-swatch').first().click()
  await page.getByTestId('fill-picker-tab-mesh').click()
  const picker = page.getByTestId('mesh-fill-picker')
  await expect(picker).toBeVisible()
  const point = async () => {
    const node = (await page.evaluate(() => window.design.getSelectedNode()))!
    return meshOfPaint(node, node.fills[0])!.mesh.points[4]
  }
  const { x, y } = await center(page)
  await drag(page, x, y, 38, 29)
  await expect(page.getByTestId('mesh-points').locator('button').nth(4)).toHaveAttribute('aria-pressed', 'true')
  const moved = (await point()).position
  expect(moved.x).toBeCloseTo(0.5 + 38 / 280, 1)
  expect(moved.y).toBeCloseTo(0.5 + 29 / 220, 1)
  const mirror = page.getByTestId('mesh-mirror')
  await expect(mirror).toHaveAttribute('aria-pressed', 'true')
  await drag(page, x + 38 + 35, y + 29, 3, 17)
  const curved = await point()
  expect(Math.abs(curved.right!.y)).toBeGreaterThan(0.04)
  // Mirroring keeps each handle's length and rotates them in opposite directions.
  const { left, right } = curved
  expect(left!.y).toBeLessThan(0)
  expect(left!.x * right!.y - left!.y * right!.x).toBeCloseTo(0, 5)
  await mirror.click()
  await expect(mirror).toHaveAttribute('aria-pressed', 'false')
  await drag(page, x + 38 + 38, y + 29 + 17, 0, 14)
  const independent = await point()
  expect(independent.right!.y).toBeGreaterThan(right!.y)
  expect(independent.left).toEqual(left)
  const color = picker.locator('input[maxlength="6"]')
  await frame(page)
  await color.click()
  const original = await color.inputValue()
  await color.fill('FF0088')
  // Force the same inspector refresh that can arrive while a mesh point is being edited.
  await page.evaluate(() => { window.design.state.sceneVersion++; window.design.requestRender() })
  await frame(page)
  await expect(color).toHaveValue('FF0088')
  await color.press('Tab')
  await frame(page)
  await expect(color).toHaveValue(/ff0088/i)
  await page.evaluate(() => window.design.undoAction())
  await expect(color).toHaveValue(original)
})

test('FX-03 Add and remove a shader next to a shadow, FX-04 drag its center', async ({ page }) => {
  await rectangle(page)
  const add = page.getByRole('button', { name: 'Add effect', exact: true })
  await add.click()
  await add.click()
  await choose(page, field(page, 'effect-type').first(), 'Shader')
  const rows = page.getByTestId('shader-effect-rows')
  const toggle = rows.locator('[data-property=effect-expand]').first()
  await toggle.click()
  await choose(page, field(page, 'effect-shader'), 'Bulge')
  const { x, y } = await center(page)
  await frame(page)
  await drag(page, x, y, 45, 28)
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  const node = (await page.evaluate(() => window.design.getSelectedNode()))!
  expect(node.effects.map(effect => effect.type)).toEqual(['SHADER', 'DROP_SHADOW'])
  const position = shaderOfEffect(node, node.effects[0])!.preset.components[0].props?.center
  expect(position).toMatchObject({ x: expect.closeTo(0.66, 2), y: expect.closeTo(0.63, 1) })
  await toggle.click()
  await rows.getByRole('button', { name: 'Remove effect' }).click()
  expect(await page.evaluate(() => window.design.getSelectedNode()?.effects.map(e => e.type))).toEqual(['DROP_SHADOW'])
})

test('FX-05 Deleted variable keeps the color and undo restores its binding', async ({ page }) => {
  await rectangle(page)
  const id = await page.evaluate(() => {
    const ed = window.design
    const graph = ed.graph
    const layer = ed.getSelectedNode()!
    const group = graph.createCollection('Theme')
    const variable = graph.createVariable('Brand', 'COLOR', group.id, layer.fills[0].color)
    graph.updateNode(layer.id, { boundVariables: { 'fills/0/color': variable.id } })
    ed.requestRender()
    return variable.id
  })
  await canvas(page).click({ position: { x: 50, y: 100 } })
  await page.getByRole('button', { name: 'Open variables' }).click()
  const token = page.getByTestId('variable-row').filter({ hasText: 'Brand' })
  await token.click()
  await page.getByTestId('variables-delete-variable').click()
  await expect(token).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('variables-dialog')).toBeHidden()
  const { x, y } = await center(page)
  await page.mouse.click(x, y)
  const mark = page.getByRole('img', { name: /variable was deleted/i })
  await expect(mark).toBeVisible()
  expect(await page.evaluate(() => window.design.getSelectedNode()?.fills[0].color.b)).toBeCloseTo(0.6)
  await page.getByRole('button', { name: 'Undo your change' }).click()
  await expect(mark).toHaveCount(0)
  expect(await page.evaluate(() => window.design.getSelectedNode()?.boundVariables['fills/0/color'])).toBe(id)
})

test('FX-06 Assign and convert Display P3, then undo the profile and color together', async ({ page }) => {
  await rectangle(page, false)
  const color = () => page.evaluate(() => window.design.graph.getChildren(window.design.state.currentPageId)[0].fills[0].color)
  const initial = await color()
  for (const mode of ['assign', 'convert']) {
    await choose(page, field(page, 'color-profile'), 'Display P3')
    await page.getByTestId('color-profile-' + mode).click()
    await expect.poll(() => page.evaluate(() => window.design.graph.documentColorSpace)).toBe('display-p3')
    if (mode === 'assign') expect(await color()).toEqual(initial)
    else expect((await color()).b).toBeCloseTo(0.584, 3)
    await page.evaluate(() => window.design.undoAction())
    await expect(field(page, 'color-profile')).toContainText('sRGB')
    expect(await color()).toEqual(initial)
  }
})

test('FX-07 Download all three FIG compression levels and reopen each copy', async ({ page }) => {
  await rectangle(page, false)
  const levels: string[] = []
  page.on('request', req => {
    const url = new URL(req.url())
    if (url.pathname === '/api/compress') levels.push(url.searchParams.get('level')!)
  })
  const copies = new Map<string, string>()
  for (const level of ['Fast', 'Smaller', 'Smallest']) {
    await choose(page, field(page, 'fig-compression'), level)
    const path = await downloadFig(page)
    expect((await stat(path)).size).toBeGreaterThan(0)
    copies.set(level, path)
  }
  expect(levels).toEqual(['3', '9', '19'])
  for (const [level, file] of copies) {
    await importFig(page, file)
    await expect(field(page, 'fig-compression')).toContainText(level)
    expect(await page.evaluate(() => window.design.graph.getChildren(window.design.state.currentPageId)[0].name))
      .toBe('Sample')
  }
})

test('FX-08 Add a third shader color stop and edit it without JSON', async ({ page }) => {
  await rectangle(page)
  await page.getByTestId('fill-picker-swatch').first().click()
  await page.getByTestId('fill-picker-tab-shader').click()
  const rows = page.getByTestId('shader-effects')
  await choose(page, rows.getByRole('button', { name: 'Shader', exact: true }), 'Conic gradient')
  await rows.getByRole('button', { name: 'Expand effect settings' }).click()
  await page.getByTestId('shader-stops-add').click()
  await page.getByTestId('fill-picker-add-stop').click()
  const hex = field(page, 'shader-stops').locator('input[maxlength="6"]')
  await expect(hex).toHaveCount(3)
  await hex.nth(1).click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('CF0021')
  await hex.nth(1).press('Tab')
  await expect.poll(async () => {
    const node = (await page.evaluate(() => window.design.getSelectedNode()))!
    return shaderOfPaint(node, node.fills[0])!.preset.components[0].props?.stops
  }).toContainEqual({ color: '#cf0021', position: 0.5 })
})

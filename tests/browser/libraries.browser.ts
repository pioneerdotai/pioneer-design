import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import { canvas, expect, field, frame, test, view, waitForEditor } from './fixture'

async function document(page: Page) {
  const title = 'Test-' + randomUUID()
  const url = process.env.DESIGN_TEST_URL!
  await expect(await page.request.post(url + 'api/documents?title=' + title)).toBeOK()
  const open = async () => {
    await page.goto(url, { waitUntil: 'domcontentloaded' })
    await page.getByRole('button', { name: 'Open ' + title, exact: true }).click({ timeout: 30_000 })
    await waitForEditor(page)
  }
  await open()
  return open
}

async function saved(page: Page) {
  await frame(page)
  await expect(page.getByText('Saved', { exact: true }).first()).toBeVisible()
}

async function publish(page: Page, id: string, name: string, update = false) {
  await view(page, /^Publish library/i)
  const dialog = page.getByRole('dialog')
  const input = dialog.getByLabel('Library ID')
  if (update) {
    await expect(input).toHaveValue(id)
    await expect(input).toBeDisabled()
  } else {
    await input.fill(id)
    await dialog.getByLabel('Library name').fill(name)
  }
  await dialog.getByRole('button', { name: 'Publish library' }).click()
  await expect(dialog).toBeHidden({ timeout: 20_000 })
  await saved(page)
}

async function seed(page: Page, id: string, name: string, red = true) {
  await page.evaluate(({ red, id }) => {
    const ed = window.design
    const g = ed.graph
    const parent = ed.state.currentPageId
    const color = { r: Number(red), g: 0, b: Number(!red), a: 1 }
    const fill = { type: 'SOLID' as const, opacity: 1, visible: true, color }
    const c = g.createCollection('Brand')
    g.createVariable('Accent', 'COLOR', c.id, color)
    const style = g.createNode('RECTANGLE', parent, { name: 'Primary', sharedStyleType: 'FILL', fills: [fill] })
    style.source.id = 'S:' + id + ','
    const button = g.createNode('COMPONENT', parent, {
      name: 'Checkout button', width: 90, height: 36, componentKey: id + '-button', fills: [fill],
    })
    g.createNode('TEXT', button.id, { name: 'Title', text: 'Buy', width: 70, height: 20 })
    ed.requestRender()
  }, { red, id })
  await publish(page, id, name)
}

async function enable(page: Page, id: string) {
  await view(page, /Manage libraries/i)
  const row = page.locator('[data-library-id="' + id + '"]')
  await row.getByRole('button', { name: 'Enable library' }).click()
  await expect(row.getByRole('button', { name: 'Disable library' })).toBeVisible()
  await page.keyboard.press('Escape')
  await saved(page)
}

async function insert(page: Page, id: string) {
  await page.getByRole('button', { name: 'List view' }).click()
  const asset = page.locator('[data-asset-id^="' + id + ':"]').first()
  await asset.getByTestId('asset-insert').click()
  await expect.poll(() => page.evaluate(() => window.design.getSelectedNode()?.type)).toBe('INSTANCE')
  return page.evaluate(() => window.design.getSelectedNode()!.id)
}

test('LB-01 Publish and reopen, LB-02 insert and reopen offline, LB-04 compare updates, LB-05 update only one instance', async ({ page, doc }) => {
  test.setTimeout(150_000)
  const id = 'ui-' + randomUUID()
  await seed(page, id, 'Checkout')
  const target = await document(page)
  await enable(page, id)
  await page.getByTestId('left-panel-assets-tab').click()
  const first = await insert(page, id)
  if (!await page.getByTestId('assets-panel').isVisible()) await page.getByTestId('left-panel-assets-tab').click()
  await insert(page, id)
  await expect.poll(() => page.evaluate(() => window.design.getSelectedNode()?.id)).not.toBe(first)
  const second = await page.evaluate(() => {
    const ed = window.design
    const node = ed.getSelectedNode()!
    ed.graph.updateNode(node.id, { x: 200 })
    ed.updateNodeWithUndo(ed.graph.getChildren(node.id)[0].id, { text: 'Local' }, 'Override title')
    ed.requestRender()
    return node.id
  })
  await saved(page)
  await page.route('**/api/*libraries*', route => route.abort())
  await target()
  const state = () => page.evaluate(ids => ids.map(id => {
    const g = window.design.graph
    const n = g.getNode(id)!
    return { x: n.x, fill: n.fills[0].color.r, text: g.getChildren(id)[0].text }
  }), [first,second])
  const before = await state()
  expect(before[1]).toMatchObject({ fill: 1, text: 'Local', x: 200 })
  await page.unroute('**/api/*libraries*')
  await doc.reopen()
  await page.evaluate(() => {
    const ed = window.design
    const button = ed.graph.getChildren(ed.state.currentPageId).find(n => n.type === 'COMPONENT')!
    ed.graph.updateNode(button.id, { fills: [{ type: 'SOLID', opacity: 1, visible: true, color: { r: 0, g: 1, b: 0, a: 1 } }] })
    ed.requestRender()
  })
  await publish(page, id, 'Checkout', true)
  await target()
  await page.evaluate(second => window.design.select([second]), second)
  await page.getByTestId('instance-update-action').click()
  await page.getByTestId('instance-review-update').click()
  const review = page.getByTestId('library-update-review')
  await expect(review.getByRole('heading', { name: /Current/ })).toBeVisible()
  await expect(review.getByRole('heading', { name: /Updated/ })).toBeVisible()
  expect(await state()).toEqual(before)
  await review.getByRole('button', { name: 'Update instance', exact: true }).click()
  await expect.poll(state).toEqual([before[0], { ...before[1], fill: 0 }])
})

test('LB-03 Find and disable a Community library without losing the placed component', async ({ page }) => {
  test.setTimeout(90_000)
  // Keep CI independent of the public service. Serve a real revision from the test workspace.
  const id = 'community-' + randomUUID()
  await seed(page, id, 'Community controls')
  const summaries = await (await page.request.get(process.env.DESIGN_TEST_URL! + 'api/libraries')).json()
  const item = summaries.find((entry: { libraryId: string }) => entry.libraryId === id)
  await page.route('**/api/libraries', route => route.fulfill({ json: [] }))
  await page.route('**/api/community-libraries', route => route.fulfill({ json: [{ ...item, community: true }] }))
  await document(page)
  await view(page, /Manage libraries/i)
  await page.getByTestId('browse-community').click()
  await page.getByLabel('Search libraries').fill('controls')
  const row = page.locator('[data-library-id="' + id + '"]')
  await row.getByRole('button', { name: 'Enable library' }).click()
  await expect(row.getByRole('button', { name: 'Disable library' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByTestId('left-panel-assets-tab').click()
  const placed = await insert(page, id)
  await view(page, /Manage libraries/i)
  await row.getByRole('button', { name: 'Disable library' }).click()
  await expect(row.getByRole('button', { name: 'Enable library' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('asset-item')).toHaveCount(0)
  expect(await page.evaluate(id => window.design.graph.getNode(id)?.type, placed)).toBe('INSTANCE')
})

test('LB-06 Select same-name styles from two libraries, LB-07 identify copies, LB-08 import a variable and reopen', async ({ page }) => {
  test.setTimeout(150_000)
  const a = 'a-' + randomUUID()
  const b = 'b-' + randomUUID()
  await seed(page, a, 'Ruby')
  await document(page)
  await seed(page, b, 'Ocean', false)
  const reopen = await document(page)
  await enable(page, a)
  await enable(page, b)
  await page.evaluate(() => {
    const ed = window.design
    ed.select([ed.createShape('RECTANGLE', 0, 0, 120, 65)])
    ed.requestRender()
  })
  await field(page, 'fill-style').first().click()
  await expect(page.getByRole('option', { name: 'Primary' })).toHaveCount(2)
  await expect(page.getByRole('listbox')).toContainText('Ocean')
  await expect(page.getByRole('listbox')).toContainText('Ruby')
  await page.getByRole('option', { name: 'Primary' }).last().click()
  const origin = () => page.evaluate(() => {
    const ed = window.design
    const ref = ed.getSelectedNode()?.fillStyleId
    return [...ed.graph.getAllNodes()].find(n => n.source.id === ref)?.librarySource?.identity.libraryId
  })
  const first = await origin()
  expect([a,b]).toContain(first)
  await field(page, 'fill-style').first().click()
  await page.getByRole('option', { name: 'Primary' }).last().click()
  await expect.poll(origin).toBe(first === a ? b : a)
  const id = await page.evaluate(() => {
    const ed = window.design
    const id = ed.createShape('RECTANGLE', 160, 0, 60, 60)
    ed.select([id])
    ed.requestRender()
    return id
  })
  expect(await page.evaluate(() => window.design.graph.variables.size)).toBe(0)
  const fill = page.getByRole('region', { name: 'Fill', exact: true })
  await fill.getByTestId('fill-picker-swatch').hover()
  await fill.getByRole('button', { name: /Apply variable/i }).click()
  await expect(page.getByText('Ruby · Brand', { exact: true })).toBeVisible()
  await page.getByText('Accent', { exact: true }).first().click()
  const key = () => page.evaluate(id => {
    const g = window.design.graph
    const variableId = g.getNode(id)?.boundVariables['fills/0/color']
    return variableId && g.variables.get(variableId)?.key
  }, id)
  await expect.poll(key).toBeTruthy()
  const savedKey = await key()
  await saved(page)
  await reopen()
  expect(await key()).toBe(savedKey)
  await canvas(page).click({ position: { x: 80, y: 120 } })
  await expect(page.getByRole('region', { name: 'Variables', exact: true })).toContainText(/Ruby|Ocean/)
  await view(page, /^Variables/)
  await page.getByTestId('variable-row').filter({ hasText: 'Accent' }).click()
  await expect(page.getByTestId('token-inspector')).toContainText(/Ruby|Ocean/)
})

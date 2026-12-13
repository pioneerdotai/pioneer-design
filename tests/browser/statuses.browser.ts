import type { Page } from '@playwright/test'
import { canvas, choose, expect, frame, test } from './fixture'

async function sections(page: Page) {
  return page.evaluate(() => {
    const ed = window.design
    const ids = ['Checkout', 'Payment'].map((name, i) => ed.graph.createNode('SECTION', ed.state.currentPageId, {
      name, x: -350 + i * 365, y: -130, width: 340, height: 240,
      fills: [{ type: 'SOLID', color: { r: .95, g: .95, b: .95, a: 1 }, visible: true, opacity: 1 }],
    }).id)
    ed.select(ids)
    ed.requestRender()
    return ids
  })
}

const statuses = (page: Page, ids: string[]) => page.evaluate(ids =>
  ids.map(id => window.design.graph.getNode(id)?.status), ids)
const names = (page: Page) => page.evaluate(() => window.design.statusWorkflow().states.map(s => s.name))

test('QA-01 Set both sections, change one canvas label and reopen', async ({ page, doc }) => {
  const ids = await sections(page)
  await choose(page, page.getByTestId('status-add'), 'Ready for dev')
  expect(await statuses(page, ids)).toEqual(['ready-for-dev', 'ready-for-dev'])
  await page.evaluate(() => window.design.clearSelection())
  await frame(page)
  const label = () => page.evaluate(id => window.design.canvasRenderers.flatMap(r => r.statusLabels)
    .find(item => item.nodeId === id)?.rect, ids[0])
  await expect.poll(label).toBeDefined()
  const rect = (await label())!
  await canvas(page).click({ position: { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 } })
  const menu = page.getByTestId('status-label-menu')
  await menu.getByRole('button', { name: 'Completed' }).click()
  await expect(menu).toBeHidden()
  expect(await statuses(page, ids)).toEqual(['completed', 'ready-for-dev'])
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
  await doc.reopen()
  expect(await statuses(page, ids)).toEqual(['completed', 'ready-for-dev'])
})

test('QA-02 Rename, add and remap statuses in one undoable draft, then discard an edit', async ({ page, doc }) => {
  const ids = await sections(page)
  await choose(page, page.getByTestId('status-add'), 'Ready for dev')
  const initial = await names(page)
  await page.getByTestId('status-edit').click()
  const dialog = page.getByTestId('statuses-dialog')
  const apply = dialog.getByTestId('statuses-apply')
  await expect(apply).toBeDisabled()
  const input = dialog.locator('[data-state-id="completed"]').getByRole('textbox', { name: 'Name' })
  await input.fill('  ')
  await expect(input).toHaveAttribute('aria-invalid', 'true')
  await expect(apply).toBeDisabled()
  await input.fill('Shipped')
  await expect(apply).toBeEnabled()
  await dialog.getByTestId('status-new').fill('Review')
  await dialog.getByTestId('status-new').press('Enter')
  await dialog.locator('[data-state-id="ready-for-dev"]').getByRole('button', { name: 'Delete status' }).click()
  await expect(dialog.getByTestId('statuses-unresolved')).toBeVisible()
  await expect(apply).toBeDisabled()
  await choose(page, dialog.getByRole('combobox', { name: 'Move to' }), 'Review')
  await expect(dialog.getByTestId('statuses-impact')).toContainText('2 layers')
  expect(await names(page)).toEqual(initial)
  expect(await statuses(page, ids)).toEqual(['ready-for-dev', 'ready-for-dev'])
  await apply.click()
  const reviewId = await page.evaluate(() => window.design.statusWorkflow().states.find(s => s.name === 'Review')?.id)
  expect(reviewId).toBeTruthy()
  expect(await names(page)).toContain('Shipped')
  expect(await statuses(page, ids)).toEqual([reviewId, reviewId])
  await page.keyboard.press('ControlOrMeta+z')
  await expect(dialog.getByTestId('status-state-row').locator('input').first()).toHaveValue(initial[0])
  expect(await names(page)).toEqual(initial)
  expect(await statuses(page, ids)).toEqual(['ready-for-dev', 'ready-for-dev'])
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await expect(input).toHaveValue('Shipped')
  await input.fill('Pending')
  await input.press('Enter')
  await dialog.getByRole('button', { name: 'Close' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Discard' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
  await doc.reopen()
  expect(await names(page)).toEqual(expect.arrayContaining(['Shipped', 'Review']))
  expect(await statuses(page, ids)).toEqual([reviewId, reviewId])
})

test('QA-03 Keep strict checks, disabled rule and canvas issues after reload', async ({ page, doc }) => {
  await page.evaluate(() => {
    const ed = window.design
    ed.graph.createNode('FRAME', ed.state.currentPageId, { name: 'Frame 1', x: 0, y: 0, width: 100, height: 80 })
    ed.requestRender()
  })
  const lint = page.getByRole('tab', { name: 'Lint' })
  const rules = page.getByRole('button', { name: 'Rules', exact: true })
  const strict = page.getByRole('menuitemradio', { name: 'Strict' })
  const marks = page.getByRole('menuitemcheckbox', { name: 'Show issues on canvas' })
  await lint.click()
  await rules.click()
  await strict.click()
  const group = page.locator('[data-rule-id="no-empty-frames"]')
  await group.getByRole('button', { name: /Empty frame/ }).hover()
  await group.getByRole('button', { name: 'Rule actions' }).click()
  await page.getByRole('menuitem', { name: 'Turn off rule' }).click()
  await expect(group).toBeHidden()
  await rules.click()
  const saved = page.waitForResponse(r => r.url().endsWith('/api/icon-preferences') &&
    r.request().method() === 'PATCH' && r.request().postDataJSON().showDesignIssues)
  await marks.click()
  expect((await saved).ok()).toBe(true)
  await doc.reopen()
  const markers = () => page.evaluate(() => window.design.canvasRenderers.flatMap(r => r.issueMarkers).length)
  await expect.poll(markers).toBeGreaterThan(0)
  await lint.click()
  await rules.click()
  await expect(strict).toHaveAttribute('aria-checked', 'true')
  await expect(marks).toHaveAttribute('aria-checked', 'true')
  await expect(group).toBeHidden()
  await page.getByRole('menuitem', { name: /Turn on 1/ }).click()
  await expect(group).toBeVisible()
})

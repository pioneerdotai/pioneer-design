import { readFile } from 'node:fs/promises'
import type { Page } from '@playwright/test'
import { canvas, expect, field, frame, test } from './fixture'

async function seed(page: Page) {
  await page.evaluate(() => {
    const ed = window.design
    ed.graph.createNode('COMPONENT', ed.state.currentPageId, {
      name: 'Badge', x: 1500, width: 60, height: 24,
      fills: [{ type: 'SOLID', visible: true, opacity: 1, color: { r: 1, g: 0, b: 0, a: 1 } }],
    })
    const collection = ed.graph.createCollection('Bundle')
    ed.graph.createVariable('color/bundle', 'COLOR', collection.id, { r: 0, g: 0.5, b: 0, a: 1 })
    ed.requestRender()
  })
}
async function blocks(page: Page) {
  return page.evaluate(() => {
    const ed = window.design
    const spec = ed.graph.getChildren(ed.state.currentPageId).find(n => n.type === 'SPEC')
    return spec ? ed.graph.getChildren(spec.id).map(node => node.text || node.type) : []
  })
}
async function edit(page: Page) {
  await page.getByTestId('spec-edit-markdown').click()
  const code = page.getByTestId('spec-markdown').locator('.cm-content')
  await expect(code).toHaveAttribute('contenteditable', 'true')
  return code
}

test('SP-01 Write a title, formatted task and lists, SP-02 nest items, filter slash commands and insert a component', async ({ page }) => {
  await seed(page)
  const keys = page.keyboard
  await keys.press('d')
  await canvas(page).click({ position: { x: 105, y: 120 } })
  await frame(page)
  await keys.type('Checkout')
  await keys.press('Enter')
  await keys.type('/bad')
  const menu = page.getByTestId('spec-insert-menu')
  await expect(menu.getByRole('option', { name: 'Badge' })).toBeVisible()
  await keys.press('Enter')
  await keys.type('**Review** /')
  await expect(menu).toBeVisible()
  await keys.press('Escape')
  await expect(menu).toBeHidden()
  await keys.press('Backspace')
  await keys.press('Enter')
  await keys.type('- one')
  await keys.press('Enter')
  await keys.press('Tab')
  await keys.type('two')
  await keys.press('Enter')
  await keys.press('Shift+Tab')
  await keys.press('Enter')
  await keys.type('/')
  await menu.getByRole('option', { name: /to-do|todo|task/i }).click()
  await keys.type('pay')
  await keys.press('Escape')
  const code = await edit(page)
  for (const part of ['# Checkout', '::instance{component="Badge"}', '**Review**', '- one', '  - two', '[ ] pay']) {
    await expect(code).toContainText(part, { useInnerText: true })
  }
})

test('SP-05 Paste a Figma spec, SP-04 edit and undo Markdown and complete blocks and variables', async ({ page }) => {
  await seed(page)
  await page.evaluate(() => {
    const data = new DataTransfer()
    data.setData('text/html', '<div data-figspec-root-guid="123">Checkout</div>')
    data.setData('text/plain', '# Checkout\n\nReview\n\n- Item\n- Pay\n')
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  await expect.poll(() => blocks(page)).toEqual(['Checkout', 'Review', 'Item\nPay'])
  const code = await edit(page)
  await expect(code).toContainText('- Pay')
  await code.click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.insertText('# Billing\n\nNotes\n')
  await expect.poll(() => blocks(page)).toEqual(['Billing','Notes'])
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => blocks(page)).toContain('Checkout')
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.insertText('# Flow\n\n::')
  await page.keyboard.press('Control+Space')
  await expect(page.locator('.cm-tooltip-autocomplete')).toContainText('instance')
  await page.keyboard.press('Escape')
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.insertText('# Flow\n\n:token{name="col')
  await page.keyboard.press('Control+Space')
  await expect(page.locator('.cm-tooltip-autocomplete')).toContainText('color/bundle')
})

test('SP-03 Open a spec token and its collection, SP-06 download the Markdown, resolved tokens and rendered component', async ({ page }) => {
  await seed(page)
  await page.evaluate(async () => {
    const ed = window.design
    await ed.placeSpecMarkdown(ed.state.currentPageId, { x: 0, y: 0 },
      '# Checkout\n\nPrimary is :token{name="color/bundle"}.\n\n::tokens{collection="Bundle"}\n::\n\n::instance{component="Badge"}\n::\n')
  })
  await expect(field(page,'spec-token').first()).toContainText('color/bundle')
  await field(page,'spec-open-variable').first().click()
  const hex = page.getByTestId('token-inspector').getByTestId('color-hex-input')
  await hex.fill('1234AB')
  await hex.press('Tab')
  await page.keyboard.press('Escape')
  await expect(field(page,'spec-token').first()).toContainText(/#1234ab/i)
  const file = page.waitForEvent('download')
  await page.getByTestId('spec-bundle').click()
  const bundle = JSON.parse(await readFile(await (await file).path(), 'utf8'))
  expect(bundle.markdown).toContain('::tokens{collection="Bundle"}')
  expect(bundle.tokens['color/bundle'].color.toLowerCase()).toBe('#1234ab')
  expect(bundle.tables.Bundle.rows[0].values[0].color.toLowerCase()).toBe('#1234ab')
  expect(Object.values(bundle.instances)[0]).toMatch(/^data:image\/png/)
})

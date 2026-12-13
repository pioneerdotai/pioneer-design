import { expect, test, view } from './fixture'

test('VR-01 Timing in milliseconds, VR-02 ease presets, handles and numeric curves remain independent in each mode', async ({ page, doc }) => {
  const ids = await page.evaluate(() => {
    const ed = window.design
    const g = ed.graph
    const c = g.createCollection('Motion')
    const timing = g.createVariable('fast', 'TIMING', c.id, 0.15)
    const ease = g.createVariable('standard', 'EASING', c.id, { easing: 'EASE_IN', bezier: { x1: 0.42, y1: 0, x2: 1, y2: 1 } })
    const mode = g.createMode(c.id, 'Reduced', c.defaultModeId)!
    ed.requestRender()
    return { timing: timing.id, ease: ease.id, defaultMode: c.defaultModeId, mode }
  })
  const values = () => page.evaluate(ids => {
    const g = window.design.graph
    return [ids.timing, ids.ease].map(id => g.variables.get(id)?.valuesByMode)
  }, ids)
  await view(page, /^Variables/)
  const row = (name: string) => page.getByTestId('variable-row').filter({ hasText: name })
  await expect(row('fast')).toContainText('150ms')
  await row('fast').click()
  const fields = page.getByTestId('token-inspector').getByRole('spinbutton')
  for (const [index, ms] of ['250', '80'].entries()) {
    await fields.nth(index).fill(ms)
    await fields.nth(index).press('Enter')
  }
  await expect(row('fast')).toContainText('250ms')
  await row('standard').click()
  await page.getByTestId('easing-field').first().click()
  await page.getByTestId('easing-handle-first').press('ArrowUp')
  await expect.poll(async () => (await values())[1]?.[ids.defaultMode]).toMatchObject({ bezier: { y1: 0.01 } })
  const curve = page.getByTestId('easing-bezier')
  await curve.fill('0.25, 0.12, 0.9, 1')
  await curve.press('Enter')
  await page.keyboard.press('Escape')
  await page.getByTestId('easing-field').nth(1).click()
  await page.getByRole('button', { name: 'Spring', exact: true }).click()
  const expected = [{ [ids.defaultMode]: 0.25, [ids.mode]: 0.08 }, {
    [ids.defaultMode]: { easing: 'CUSTOM_CUBIC', bezier: { x1: 0.25, y1: 0.12, x2: 0.9, y2: 1 } },
    [ids.mode]: { easing: 'GENTLE_SPRING' },
  }]
  await expect.poll(values).toMatchObject(expected)
  await expect(page.getByText('Saved', { exact: true }).first()).toBeVisible()
  await doc.reopen()
  await expect.poll(values).toMatchObject(expected)
  await view(page, /^Variables/)
  for (const label of ['Timing', 'Easing']) {
    await page.getByTestId('variables-add-variable').click()
    await page.getByRole('menuitem', { name: new RegExp(label) }).click()
    await expect.poll(() => page.evaluate(type =>
      window.design.graph.getLiveVariables().filter(v => v.type === type).length, label.toUpperCase())).toBe(2)
  }
})

test('VR-03 Keyboard opens the two collection badge without clipping the layer name', async ({ page }) => {
  await page.evaluate(() => {
    const ed = window.design
    const g = ed.graph
    const a = g.createCollection('Theme')
    const b = g.createCollection('Density')
    const variableModes = { [a.id]: g.createMode(a.id, 'Dark')!, [b.id]: g.createMode(b.id, 'Compact')! }
    g.createNode('FRAME', ed.state.currentPageId, { name: 'Profile', variableModes })
    ed.requestRender()
  })
  const item = page.getByRole('treeitem', { name: /Profile/ })
  const row = item.locator('[data-slot=row]')
  await row.evaluate(el => { el.style.width = '170px' })
  await row.click({ position: { x: 4, y: 4 } })
  await page.keyboard.press('Tab')
  await expect(row.locator('[data-slot=variable-mode]')).toBeFocused()
  await expect(page.getByRole('tooltip')).toContainText(/Theme: Dark.*Density: Compact/)
  expect(await row.locator('[data-slot=name]').evaluate(el => el.clientWidth >= el.scrollWidth)).toBe(true)
})

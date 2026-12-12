import { resolve } from 'node:path'
import { canvas, choose, downloadFig, expect, field, frame, importFig, number, test, view } from './fixture'

test.beforeEach(async ({ page }) => {
  await page.evaluate(() => window.design.pasteText('Hello world\nTasks', 0, 0, []))
  await expect(page.getByTestId('typography')).toBeVisible()
})

test('TX-01 Add, change and remove a link on just the selected word', async ({ page }) => {
  await page.evaluate(() => {
    const ed = window.design
    ed.startTextEditing(ed.getSelectedNode()!.id)
    ed.textEditor!.selectAll()
  })
  await page.keyboard.press('ArrowLeft')
  for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+ArrowRight')
  expect(await page.evaluate(() => window.design.textEditor?.getSelectedText())).toBe('Hello')
  await page.keyboard.press('ControlOrMeta+k')
  const link = field(page, 'text-link')
  await expect(link).toBeFocused()
  for (const url of ['https://example.org/one', 'https://example.org/two']) {
    await link.fill(url)
    await link.press('Enter')
    expect(await page.evaluate(() => {
      const ed = window.design
      const node = ed.getSelectedNode()!
      return [ed.getTextLink(node.id)?.value, node.styleRuns.map(run => [run.start, run.length])]
    })).toEqual([url, [[0, 5]]])
  }
  await field(page, 'remove-text-link').click()
  await expect(link).toHaveValue('')
  expect(await page.evaluate(() => window.design.getTextLink(window.design.getSelectedNode()!.id))).toBeNull()
})

test('TX-02 Tabular numbers and ligatures on a mixed text selection', async ({ page }) => {
  await field(page, 'more-font-features').click()
  await choose(page, field(page, 'number-style'), 'Tabular lining')
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const ed = window.design
    const first = ed.getSelectedNode()!.id
    await ed.pasteText('Another layer', 170, 100, [])
    ed.select([first, ed.getSelectedNode()!.id])
  })
  await field(page, 'font-feature-liga').click()
  const settings = await page.evaluate(() =>
    [...window.design.state.selectedIds].map(id => window.design.graph.getNode(id)?.fontFeatures))
  expect(settings).toHaveLength(2)
  expect(settings[0]).toContainEqual({ tag: 'TNUM', enabled: true })
  for (const features of settings) expect(features).toContainEqual({ tag: 'LIGA', enabled: false })
})

test('TX-03 Change underline details, undo skip ink and TX-04 trim the text', async ({ page }) => {
  await page.evaluate(() => {
    const ed = window.design
    ed.graph.updateNode(ed.getSelectedNode()!.id, { textDecoration: 'UNDERLINE', text: 'Typography' })
    ed.requestRender()
  })
  await number(page, field(page, 'textDecorationThickness'), 5)
  await number(page, field(page, 'textUnderlineOffset'), 4)
  const selected = () => page.evaluate(() => window.design.getSelectedNode())
  expect(await selected()).toMatchObject({ textDecorationThickness: 5, textUnderlineOffset: 4 })
  const before = await selected()
  await field(page, 'decoration-skip-ink').click()
  expect((await selected())?.textDecorationSkipInk).toBe(!before?.textDecorationSkipInk)
  await page.evaluate(() => window.design.undoAction())
  expect((await selected())?.textDecorationSkipInk).toBe(before?.textDecorationSkipInk)
  await field(page, 'vertical-trim').click()
  await page.getByRole('option').last().click()
  await expect.poll(async () => (await selected())?.leadingTrim).toBe('CAP_HEIGHT')
  await expect.poll(async () => (await selected())!.height).toBeLessThan(before!.height)
})

test('TX-05 Select font sources, TX-06 retry a missing face and TX-07 apply both small caps modes', async ({ page }) => {
  // Keep the network deterministic while exercising the actual provider, font loader and shaping engine.
  const family = 'EB Garamond'
  const file = resolve('node_modules/@expo-google-fonts/eb-garamond/400Regular/EBGaramond_400Regular.ttf')
  await page.route('**/api/google-fonts', route => route.fulfill({
    json: { familyMetadataList: [{ family, fonts: { '400': {} }, category: 'Serif', axes: [], subsets: ['latin'] }] },
  }))
  await page.route('**/api/google-symbols', route => route.fulfill({ body: '\n{"families":[]}' }))
  await page.route('**/api/google-font-css?*', route => route.fulfill({
    contentType: 'text/css',
    body: `/* latin */
    @font-face {
      font-family: 'EB Garamond';
      font-style: normal;
      font-weight: 400;
      src: url(https://fonts.gstatic.com/s/ebgaramond/regular.ttf) format('truetype');
      unicode-range: U+0000-00FF;
    }`,
  }))
  await page.route('https://fonts.gstatic.com/s/ebgaramond/regular.ttf', route =>
    route.fulfill({ path: file, headers: { 'access-control-allow-origin': '*' } }))

  const textCase = page.getByRole('combobox', { name: 'Text case' })
  const caps = page.getByRole('option', { name: /small caps/i })
  await textCase.click()
  await expect(caps).toHaveCount(2)
  await expect(caps.first()).toBeDisabled()
  await expect(caps.last()).toBeDisabled()
  await page.keyboard.press('Escape')
  await page.evaluate(fontFamily => {
    const ed = window.design
    ed.graph.updateNode(ed.getSelectedNode()!.id, { fontFamily })
    ed.clearSelection()
    ed.requestRender()
  }, family)
  const banner = page.getByTestId('font-status-banner')
  await page.getByTestId('font-status-toggle').click()
  await expect(banner).toContainText(family)
  await page.getByTestId('font-status-select').click()
  expect(await page.evaluate(() => window.design.getSelectedNode()?.fontFamily)).toBe(family)
  await canvas(page).click({ position: { x: 80, y: 90 } })
  await view(page, /Editing/i)
  await page.getByTestId('settings-online-fonts').click()
  await expect(page.getByTestId('settings-font-google')).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByTestId('settings-font-fontsource')).toHaveAttribute('aria-checked', 'false')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('editor-settings')).toBeHidden()
  await page.getByTestId('font-status-retry').click()
  await expect(banner).toBeHidden()
  await page.getByTestId('layers-tree').getByText('Hello world', { exact: false }).first().click()
  for (const [i, value] of ['SMALL_CAPS', 'SMALL_CAPS_FORCED'].entries()) {
    await textCase.click()
    await caps.nth(i).click()
    expect(await page.evaluate(() => window.design.getSelectedNode()?.textCase)).toBe(value)
  }
})

test('TX-08 Tick the second line on the canvas and open the downloaded FIG', async ({ page }) => {
  await field(page, 'list-style').getByRole('button', { name: /checklist/i }).click()
  await frame(page)
  const position = await page.evaluate(() => {
    const ed = window.design
    const node = ed.getSelectedNode()!
    const layout = ed.renderer!.buildParagraph(node)
    try {
      const box = layout.getMarkers().filter(m => m.kind === 'checkbox')[1]
      const x = node.x + box.x + box.em * 0.35
      const y = node.y + box.y - box.em * 0.35
      return { x: ed.state.panX + x * ed.state.zoom, y: ed.state.panY + y * ed.state.zoom }
    } finally {
      layout.delete()
    }
  })
  await canvas(page).click({ position })
  const ticks = () => page.evaluate(() => window.design.graph.getChildren(window.design.state.currentPageId)[0]
    .textParagraphs.map(p => [p.listType, !!p.checked]))
  const expected = [['CHECKLIST', false], ['CHECKLIST', true]]
  await expect.poll(ticks).toEqual(expected)
  await importFig(page, await downloadFig(page))
  expect(await ticks()).toEqual(expected)
})

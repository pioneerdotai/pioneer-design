import type { Page } from '@playwright/test'
import { canvas, choose, drag, expect, frame, test, waitForEditor } from './fixture'

const code = (page: Page) => page.getByTestId('code-panel').locator('.cm-content')
const open = (page: Page) => page.getByRole('tab', { name: 'Code', exact: true }).click()
const select = (page: Page, source: string) => choose(page, page.getByTestId('code-panel-source'), source)
const style = (page: Page, label: string) =>
  page.getByTestId('code-panel-styling').getByRole('button', { name: label, exact: true })
const reset = (page: Page) => page.getByTestId('code-panel-reset').click()
const selection = (page: Page) => page.evaluate(() => window.design.getSelectedNode())
async function seed(page: Page) {
  return page.evaluate(() => {
    const ed = window.design
    const id = ed.createShape('RECTANGLE', -120, -80, 200, 150)
    ed.select([id])
    ed.requestRender()
    return id
  })
}
async function write(page: Page, text: string) {
  await expect(code(page)).toHaveAttribute('aria-readonly', 'false')
  await code(page).fill(text)
  await expect(page.getByTestId('code-panel-status')).toHaveAttribute('data-tone', 'success')
}
async function undo(page: Page) {
  await page.getByRole('tab', { name: 'Design', exact: true }).click()
  await page.keyboard.press('ControlOrMeta+z')
}

test('CD-01 JSX preserves the ID and commits consecutive widths as one step on source change', async ({ page }) => {
  const id = await seed(page)
  await open(page)
  await expect(code(page)).toContainText('w={200}')
  const before = await canvas(page).screenshot()
  for (const width of [240, 280]) {
    await code(page).locator('span', { hasText: width === 240 ? /^200$/ : /^240$/ }).first().dblclick()
    await page.keyboard.type(String(width))
    await expect.poll(() => selection(page)).toMatchObject({ width, id })
  }
  await frame(page)
  expect((await canvas(page).screenshot()).equals(before)).toBe(false)
  await select(page, 'HTML')
  await expect(code(page)).toContainText('<div')
  await undo(page)
  await expect.poll(() => selection(page)).toMatchObject({ width: 200, id })
})

test('CD-02 Write JSX on an empty canvas inserts both roots and persists them', async ({ page, doc }) => {
  await open(page)
  await page.getByRole('button', { name: 'Write JSX' }).click()
  await write(page, '<><Rectangle name="One" w={80} h={70}/><Ellipse name="Two" x={110} w={50} h={40}/></>')
  const roots = () => page.evaluate(() => window.design.graph.getChildren(window.design.state.currentPageId).map(n => n.name))
  expect(await roots()).toEqual(['One', 'Two'])
  await expect(page.getByText('Saved', { exact: true }).first()).toBeVisible()
  await doc.reopen()
  expect(await roots()).toEqual(['One', 'Two'])
})

// Exercise the app-view restrictions locally without a host or real document.
async function restrictPreview(page: Page) {
  await page.evaluate(() => {
    const csp = document.createElement('meta')
    csp.httpEquiv = 'Content-Security-Policy'
    csp.content = "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; frame-src 'none'; worker-src 'none'; object-src 'none'"
    document.head.append(csp)
  })
}

test('CD-03 JSX restricts host access, time and data, then accepts a valid component', async ({ page }) => {
  const id = await seed(page)
  await restrictPreview(page)
  const requests: string[] = []
  page.on('request', req => { if (req.url().includes('sandbox-probe.invalid')) requests.push(req.url()) })
  await open(page)
  const error = page.getByTestId('code-panel-error')
  for (const [text, message] of [
    ['/*' + 'a'.repeat(256000) + '*/', 'source is too large'],
    ['<Frame>{String(window.parent.document)}</Frame>', 'window'],
    ['<Frame>{fetch("https://sandbox-probe.invalid/leak")}</Frame>', 'fetch'],
    ['(() => { while (true) {} })()', 'timed out'],
    ['<Frame>{Array(5001).fill("a")}</Frame>', 'array that is too long'],
    ['<Text>{"x".repeat(2000001)}</Text>', 'output is too large'],
    ['<Text>{"x".repeat(100001)}</Text>', 'string that is too long'],
  ]) {
    await code(page).fill(text)
    await expect(error).toContainText(message)
    expect(await selection(page)).toMatchObject({ id, width: 200 })
  }
  expect(requests).toEqual([])
  await write(page, 'const Card = ({ show }) => <Frame name="Recovered" w={310} fill={solid("#fff")}>{show ? [1,2].map(i => <Text>{i}</Text>) : null}</Frame>\nreturn <Card show />')
  await expect(error).toHaveCount(0)
  expect((await selection(page))?.childIds).toHaveLength(2)
})

test('CD-04 HTML and CSS preview color and children, reset and undo preserve siblings', async ({ page }) => {
  const id = await seed(page)
  await restrictPreview(page)
  const sibling = await page.evaluate(() => {
    const ed = window.design
    return ed.graph.createNode('ELLIPSE', ed.state.currentPageId, { name: 'Untouched', x: 300 }).id
  })
  await open(page)
  await select(page, 'HTML')
  await style(page, 'CSS').click()
  await expect(code(page)).toContainText('<style>')
  const red = '<style>.card{width:240px;height:120px;background:#ff0000}</style><div class="card"></div>'
  await write(page, red)
  expect(await selection(page)).toMatchObject({ width: 240, fills: [{ color: { r: 1, g: 0, b: 0 } }] })
  await reset(page)
  await expect.poll(() => selection(page)).toMatchObject({ id, width: 200 })
  await write(page, red)
  await write(page, red.replace('#ff0000', '#0000ff').replace('</div>', '<span>Checkout</span></div>'))
  const node = await selection(page)
  expect(node).toMatchObject({ width: 240, fills: [{ color: { r: 0, g: 0, b: 1 } }] })
  expect(node?.childIds.length).toBeGreaterThan(0)
  await undo(page)
  await expect.poll(() => selection(page)).toMatchObject({ id, width: 200 })
  expect(await page.evaluate(() => window.design.graph.getChildren(window.design.state.currentPageId).map(n => n.id))).toEqual([id, sibling])
})

test('CD-05 Hover a child tag, then resize its frame on canvas without losing a comment or expression', async ({ page }) => {
  await page.evaluate(() => {
    const ed = window.design
    Object.assign(ed.state, { zoom: 1, panX: 0, panY: 0 })
    const id = ed.createShape('FRAME', 100, 100, 300, 160)
    ed.select([id])
  })
  await open(page)
  const jsx = '// Pricing card\n<Frame name="Card" w={300} h={160} fill="#fff">\n  <Rectangle name="Swatch" w={40 * 2} h={50} fill="#ff0000" />\n</Frame>'
  await write(page, jsx)
  const swatch = code(page).locator('.cm-line', { hasText: 'Swatch' })
  await swatch.hover({ position: { x: 32, y: 7 } })
  await expect.poll(() => page.evaluate(() => {
    const ed = window.design
    return ed.graph.getNode(ed.state.codeFocusNodeId ?? '')?.name
  })).toBe('Swatch')
  const area = (await canvas(page).boundingBox())!
  await drag(page, area.x + 400, area.y + 260, 60, 0)
  await expect.poll(async () => (await selection(page))?.width).toBe(360)
  await expect(code(page)).toContainText('w={360}')
  expect(await code(page).locator('.cm-line').allTextContents()).toEqual(jsx.replace('300', '360').split('\n'))
})

test('CD-06 Invalid JSX keeps the last preview, reset restores original and cancels pending edits', async ({ page }) => {
  const id = await seed(page)
  await open(page)
  await write(page, '<Rectangle name="Last valid" w={270} h={60} />')
  await code(page).fill('<Rectangle w={')
  await expect(page.getByTestId('code-panel-error')).toBeVisible()
  expect(await selection(page)).toMatchObject({ name: 'Last valid', width: 270, id })
  await reset(page)
  await expect(code(page)).toContainText('w={200}')
  await expect(page.getByTestId('code-panel-error')).toHaveCount(0)
  await code(page).fill('<Rectangle w={400}/>')
  await reset(page)
  await expect(code(page)).toContainText('w={200}')
  await page.waitForTimeout(450)
  expect(await selection(page)).toMatchObject({ id, width: 200 })
})

test('CD-07 Underline small type at its size attribute and highlight the offending layer', async ({ page }) => {
  const id = await page.evaluate(() => {
    const ed = window.design
    const card = ed.createShape('FRAME', 50, 50, 250, 100)
    const text = ed.graph.createNode('TEXT', card, {
      name: 'Fine print', text: 'Terms apply', width: 180, height: 14, fontSize: 10,
      fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 }, visible: true, opacity: 1 }],
    })
    ed.select([card])
    ed.requestRender()
    return text.id
  })
  await open(page)
  const warning = code(page).locator('.cm-lintRange-warning', { hasText: 'size={10}' })
  await expect(warning).toHaveText('size={10}')
  await warning.hover()
  await expect.poll(() => page.evaluate(() => window.design.state.codeFocusNodeId)).toBe(id)
  await expect(page.locator('.cm-tooltip-lint')).toBeVisible()
})

test('CD-08 Copy all code, JSX reference and selection link with confirmation, follow link', async ({ page, context }) => {
  const pageId = await page.evaluate(async () => {
    const ed = window.design
    const second = ed.graph.addPage('Handoff')
    await ed.switchPage(second.id)
    return second.id
  })
  const id = await seed(page)
  const copied: string[] = []
  await page.exposeFunction('saveTestCopy', (text: string) => copied.push(text))
  await page.evaluate(() => {
    const writeText = (window as unknown as { saveTestCopy: (value: string) => Promise<void> }).saveTestCopy
    Object.defineProperty(navigator, 'clipboard', { value: { writeText } })
    document.execCommand = () => { throw new Error('No system clipboard in tests') }
  })
  await open(page)
  await expect(code(page)).toContainText('Rectangle')
  await page.getByTestId('code-panel-copy').click()
  await expect(page.getByTestId('code-panel-copy')).toContainText('Copied')
  expect(copied[0]).toBe((await code(page).locator('.cm-line').allTextContents()).join('\n'))
  for (const type of ['ref', 'link']) {
    const button = page.getByTestId('code-panel-copy-' + type)
    await button.click()
    await expect(button).toHaveAccessibleName('Copied')
  }
  expect(copied[1]).toContain('Frame')
  const link = new URL(copied[2])
  expect(link.search).toBe('')
  expect(new URLSearchParams(link.hash.slice(1)).getAll('layer')).toEqual([id])
  await expect(page.getByText('Saved', { exact: true }).first()).toBeVisible()
  const other = await context.newPage()
  await other.goto(link.href)
  await waitForEditor(other)
  expect(await other.evaluate(() => window.design.state.currentPageId)).toBe(pageId)
  expect(await selection(other)).toMatchObject({ id, width: 200 })
  await other.close()
  await page.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.reject(new Error('Test permission denied'))
  })
  await page.getByTestId('code-panel-copy').click()
  await expect(page.getByTestId('code-panel-error')).toContainText('Could not copy')
  await expect(page.getByTestId('code-panel-copy')).toHaveText('Copy')
  expect(copied).toHaveLength(3)
})

test('CD-09 Tailwind by default, CSS persists across documents for HTML, Vue and React', async ({ page, request }) => {
  await seed(page)
  await open(page)
  await select(page, 'HTML')
  await expect(code(page)).toContainText('w-50')
  await write(page, '<div class="w-60 h-30 bg-red-500">Tailwind</div>')
  expect(await selection(page)).toMatchObject({ width: 240, height: 120 })
  const saved = page.waitForResponse(r => r.url().endsWith('api/icon-preferences') && r.request().method() === 'PATCH' && !!r.request().postData()?.includes('codeStyling'))
  await style(page, 'CSS').click()
  expect((await saved).ok()).toBe(true)
  const url = process.env.DESIGN_TEST_URL!
  const name = 'Styles-' + Date.now()
  await expect(await request.post(url + 'api/documents?title=' + name)).toBeOK()
  await page.goto(url)
  await page.getByRole('button', { name: 'Open ' + name, exact: true }).click()
  await waitForEditor(page)
  await seed(page)
  await open(page)
  for (const [source, css] of [['HTML', '<style>'], ['Vue', '<style scoped>'], ['React', '.module.css']]) {
    await select(page, source)
    await expect(code(page)).toContainText(css)
    await expect(code(page)).toHaveAttribute('aria-readonly', String(source !== 'HTML'))
  }
})

test('CD-10 Vue and React generate tv() variants, HTML offers only CSS and Tailwind', async ({ page }) => {
  await page.evaluate(() => {
    const ed = window.design
    const set = ed.graph.createNode('COMPONENT_SET', ed.state.currentPageId, {
      name: 'Button', componentPropertyDefinitions: [
        { id: 'size', name: 'Size', type: 'VARIANT', variantOptions: ['S', 'M'], defaultValue: 'S' },
      ],
    })
    for (const Size of ['S', 'M']) ed.graph.createNode('COMPONENT', set.id, {
      name: 'Size=' + Size, componentPropertyValues: { Size }, width: Size === 'S' ? 80 : 120, height: 40,
    })
    ed.select([set.id])
    ed.requestRender()
  })
  await open(page)
  await select(page, 'Vue')
  await style(page, 'Tailwind Variants').click()
  for (const source of ['Vue', 'React']) {
    if (source === 'React') await select(page, source)
    await expect(code(page)).toContainText('tv(')
    await expect(code(page)).toContainText('variants:')
    await expect(code(page)).toHaveAttribute('aria-readonly', 'true')
  }
  await select(page, 'HTML')
  await expect(style(page, 'Tailwind Variants')).toHaveCount(0)
  await expect(style(page, 'Tailwind')).toBeVisible()
})

test('CD-01 Preserve sibling order and save immediately when leaving during a pending preview', async ({ page, doc }) => {
  const ids = await page.evaluate(() => {
    const ed = window.design
    const roots = ['Left', 'Middle', 'Right'].map((name, i) => ed.graph.createNode('RECTANGLE', ed.state.currentPageId, {
      name, x: i * 150, width: 100, height: 60,
    }).id)
    ed.select([roots[2], roots[0]])
    ed.requestRender()
    return roots
  })
  await open(page)
  await expect(code(page)).toContainText('Right')
  await code(page).fill('<><Rectangle name="Left" w={110} h={60} /><Rectangle name="Right" w={120} h={60} /></>')
  await page.getByRole('button', { name: 'Back to designs' }).click()
  await expect(page.getByRole('button', { name: 'New design' })).toBeVisible()
  await doc.reopen()
  expect(await page.evaluate(() => window.design.graph.getChildren(window.design.state.currentPageId)
    .map(n => [n.id, n.name, n.width]))).toEqual([[ids[0], 'Left', 110], [ids[1], 'Middle', 100], [ids[2], 'Right', 120]])
})

test('CD-06 Respect locked children and read-only documents', async ({ page }) => {
  await page.evaluate(() => {
    const ed = window.design
    const id = ed.createShape('FRAME', -80, -60, 200, 150)
    ed.graph.createNode('RECTANGLE', id, { name: 'Locked child', locked: true, width: 50 })
    ed.select([id])
    ed.requestRender()
  })
  await open(page)
  await code(page).fill('<Frame w={900} />')
  await expect(page.getByTestId('code-panel-error')).toContainText('Unlock')
  await reset(page)
  await expect(code(page)).toContainText('Locked child')
  expect(await selection(page)).toMatchObject({ width: 200 })
  await page.evaluate(() => window.design.setReadOnly(true))
  await expect(code(page)).toHaveAttribute('aria-readonly', 'true')
  await select(page, 'HTML')
  await expect(code(page)).toContainText('div')
  await expect(code(page)).toHaveAttribute('aria-readonly', 'true')
})

test('CD-03 JSX helpers resolve variable modes, refs, connectors and namespaced tags', async ({ page }) => {
  await open(page)
  await page.getByRole('button', { name: 'Write JSX' }).click()
  await write(page, [
    'const vars = defineVars("Theme", { Page: "#ffffff" }, { mode: "Light" })',
    'const dark = defineMode(vars, "Dark", { Page: "#111111" })',
    'const a = ref(), b = ref()',
    'return <Frame name="Diagram" w={500} h={400} mode={dark} fill={vars.Page}>',
    '  <Frame name="A" ref={a} w={50} h={80} />',
    '  <Frame name="B" ref={b} x={250} w={80} h={60} />',
    '  <Connector from={a} to={b} />',
    '  <Switch.Root name="Toggle"><Switch.Thumb /></Switch.Root>',
    '</Frame>',
  ].join('\n'))
  const result = await page.evaluate(() => {
    const ed = window.design
    const root = ed.getSelectedNode()!
    const nodes = ed.graph.getChildren(root.id)
    const edge = nodes.find(n => n.type === 'CONNECTOR')
    return { names: nodes.map(n => n.name), a: nodes[0].id, b: nodes[1].id,
      from: edge?.connectorStart?.nodeId, to: edge?.connectorEnd?.nodeId,
      modes: [...ed.graph.variableCollections.values()].map(c => c.modes.map(m => m.name)) }
  })
  expect(result.names).toContain('Toggle')
  expect(result.modes).toContainEqual(['Light', 'Dark'])
  expect([result.from, result.to]).toEqual([result.a, result.b])
})

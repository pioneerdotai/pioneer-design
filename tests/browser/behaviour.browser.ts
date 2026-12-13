import type { Page } from '@playwright/test'
import { choose, expect, field, frame, number, test } from './fixture'

const labels = {
  popover: 'Popover', tooltip: 'Tooltip', hoverCard: 'Hover card',
  dropdownMenu: 'Dropdown menu', select: 'Select', dialog: 'Dialog',
} as const
type Overlay = keyof typeof labels

// Build the two master variants and their slots, then wire them through the inspector.
async function overlay(page: Page, kind: Overlay, nested?: string) {
  const ids = await page.evaluate(({ kind, nested }) => {
    const ed = window.design
    const g = ed.graph
    const pageId = ed.state.currentPageId
    Object.assign(ed.state, { panX: 0, panY: 0, zoom: 1 })
    const set = g.createNode('COMPONENT_SET', pageId, {
      name: kind, x: nested ? 570 : 100, y: 60, width: 400, height: 160,
      componentPropertyDefinitions: [
        { id: 'open', name: 'Open', type: 'VARIANT', defaultValue: 'Off', variantOptions: ['Off', 'On'] },
        { id: 'value', name: 'Value', type: 'TEXT', defaultValue: 'Pick a fruit' },
        ...['Trigger', 'Content', 'Title'].map(name => ({ id: name, name, type: 'SLOT' as const, defaultValue: '' })),
      ],
    })
    const slot = (propertyId: string) => [{ propertyId, field: 'SLOT_CONTENT' as const }]
    const main = g.createNode('FRAME', pageId, {
      name: 'Screen', x: 100, y: 280, width: 420, height: 320,
      fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1, a: 1 }, visible: true, opacity: 1 }],
    })
    let component = ''
    let apple = ''
    for (const [i, open] of ['Off', 'On'].entries()) {
      const variant = g.createNode('COMPONENT', set.id, {
        name: 'Open=' + open, x: 10 + 200 * i, y: 10, width: 130, height: 28,
        componentPropertyValues: { Open: open },
      })
      const trigger = g.createNode('FRAME', variant.id, {
        name: 'Trigger', width: 130, height: 28, componentPropertyReferences: slot('Trigger'),
      })
      g.createNode('TEXT', trigger.id, {
        name: 'Label', text: 'Pick a fruit', width: 120, height: 20,
        componentPropertyReferences: [{ propertyId: 'value', field: 'TEXT' }],
      })
      if (!i) component = variant.id
      if (!i && nested) continue
      const content = g.createNode('FRAME', variant.id, {
        name: 'Content', y: 36, width: 170, height: 120, layoutMode: 'VERTICAL',
        layoutPositioning: 'ABSOLUTE', visible: !!i, componentPropertyReferences: slot('Content'),
      })
      if (nested) {
        const title = g.createNode('FRAME', content.id, {
          name: 'Title', width: 130, height: 24, componentPropertyReferences: slot('Title'),
        })
        g.createNode('TEXT', title.id, { name: 'Words', text: 'Fruits', width: 100, height: 20 })
        g.createInstance(nested, content.id, {})
      } else {
        for (const fruit of ['Apple', 'Banana']) {
          const item = g.createNode('TEXT', content.id, { name: fruit, text: fruit, width: 100, height: 20 })
          if (i && fruit === 'Apple') apple = item.id
        }
      }
    }
    g.createInstance(component, main.id, { x: 20, y: 20 })
    ed.select([set.id])
    ed.requestRender()
    return { component, screen: main.id, apple }
  }, { kind, nested })
  await frame(page)
  await field(page, 'add-behaviour').click()
  await page.getByRole('option', { name: new RegExp('^' + labels[kind]) }).click()
  const bindings = ['Trigger', 'Content', 'Open']
  if (kind === 'select') bindings.push('Value')
  if (kind === 'dialog') bindings.push('Title')
  for (const name of bindings) {
    const property = ['Open', 'Value'].includes(name) ? 'value' : 'part'
    const control = field(page, 'behaviour-' + property + '-' + name.toLowerCase())
    if (!(await control.isVisible())) await page.getByRole('button', { name: 'More options' }).click()
    await choose(page, control, name)
  }
  return ids
}

async function preview(page: Page, id: string) {
  await page.getByTestId('editor-start-preview').click()
  const screen = page.locator('[data-island="' + id + '"]')
  await expect(screen).toBeVisible()
  return { screen, trigger: screen.locator('[aria-haspopup]').first(), apple: screen.getByText('Apple') }
}

test('BH-01 Popover opens on click and dismisses on Escape or outside press', async ({ page }) => {
  const ids = await overlay(page, 'popover')
  const { screen, trigger, apple } = await preview(page, ids.screen)
  await expect(apple).toBeHidden()
  await trigger.click()
  await expect(apple).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(apple).toBeHidden()
  await trigger.click()
  await expect(apple).toBeVisible()
  await screen.click({ position: { x: 380, y: 220 } })
  await expect(apple).toBeHidden()
})

test('BH-01 Tooltip describes its trigger on hover and closes without leaving Preview', async ({ page }) => {
  const ids = await overlay(page, 'tooltip')
  const { trigger, apple } = await preview(page, ids.screen)
  await trigger.hover()
  await expect(apple).toBeVisible()
  await expect(trigger).toHaveAccessibleDescription(/Apple/)
  await page.keyboard.press('Escape')
  await expect(apple).toBeHidden()
  await expect(trigger).toBeVisible()
})

test('BH-01 Hover card stays open when focus moves into its content', async ({ page }) => {
  const ids = await overlay(page, 'hoverCard')
  const { trigger, apple } = await preview(page, ids.screen)
  await trigger.focus()
  await expect(apple).toBeVisible()
  // Stand in for a link inside the card and move focus past the trigger.
  await apple.evaluate(el => { el.tabIndex = -1 })
  await apple.focus()
  await expect(apple).toBeFocused()
  await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 400)))
  await expect(apple).toBeVisible()
})

for (const kind of ['select', 'dropdownMenu'] as const) {
  test('BH-02 ' + labels[kind] + ' opens and chooses an item from the keyboard', async ({ page }) => {
    const ids = await overlay(page, kind)
    const { screen, trigger, apple } = await preview(page, ids.screen)
    await trigger.press('ArrowDown')
    // A canvas repaint while the list is open must preserve its state and focus.
    await page.evaluate(() => window.design.requestRepaint())
    await frame(page)
    const item = kind === 'select' ? 'option' : 'menuitem'
    await expect(screen.getByRole(item, { name: 'Apple' })).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await expect(screen.getByRole(item, { name: 'Banana' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(apple).toBeHidden()
    if (kind === 'select') await expect(trigger).toContainText('Banana')
    await expect(trigger).toBeFocused()
  })
}

test('BH-03 Dialog keeps the backdrop until Escape closes the nested select first', async ({ page }) => {
  const list = await overlay(page, 'select')
  await page.evaluate(id => window.design.graph.deleteNode(id), list.screen)
  const ids = await overlay(page, 'dialog', list.component)
  const { screen } = await preview(page, ids.screen)
  const backdrop = screen.locator('[data-island-backdrop]')
  await screen.locator('[aria-haspopup=dialog]').click()
  const dialog = screen.getByRole('dialog', { name: 'Fruits' })
  await expect(dialog).toBeVisible()
  await expect(backdrop).toBeVisible()
  await screen.locator('[aria-haspopup=listbox]').click()
  await expect(screen.getByRole('listbox')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(screen.getByRole('listbox')).toBeHidden()
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(backdrop).toHaveCount(0)
})

test('BH-04 Menu navigation skips a layer marked as a label and undo restores its role', async ({ page }) => {
  const ids = await overlay(page, 'dropdownMenu')
  await page.evaluate(id => window.design.select([id]), ids.apple)
  const role = page.getByRole('combobox', { name: 'Role', exact: true })
  await choose(page, role, 'Label')
  await expect(role).toContainText('Label')
  const { screen, trigger } = await preview(page, ids.screen)
  await trigger.press('ArrowDown')
  await expect(screen.getByRole('menuitem')).toHaveCount(1)
  await expect(screen.getByRole('menuitem', { name: 'Banana' })).toBeFocused()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Exit preview' }).click()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(role).toContainText('Item')
})

test('BH-05 Switch transition follows duration and easing variables in the instance mode', async ({ page }) => {
  const instanceId = await page.evaluate(() => {
    const store = window.design
    Object.assign(store.state, { panX: 0, panY: 0, zoom: 1 })
    const motion = store.graph.createCollection('Motion')
    const reduced = store.graph.createMode(motion.id, 'Reduced')!
    const timing = store.graph.createVariable('Fast', 'TIMING', motion.id, 0.15)
    timing.valuesByMode[reduced] = 0
    const curve = store.graph.createVariable('Standard', 'EASING', motion.id, { easing: 'LINEAR' })
    curve.valuesByMode[reduced] = { easing: 'EASE_IN' }
    const graph = store.graph
    const pageId = store.state.currentPageId
    const solid = (r: number, g: number, b: number) => [
      { type: 'SOLID' as const, color: { r, g, b, a: 1 }, opacity: 1, visible: true }
    ]
    const set = graph.createNode('COMPONENT_SET', pageId, {
      name: 'Switch',
      x: 120,
      y: 120,
      width: 200,
      height: 80,
      componentPropertyDefinitions: [
        {
          id: 'state',
          name: 'State',
          type: 'VARIANT',
          defaultValue: 'Off',
          variantOptions: ['On', 'Off']
        }
      ]
    })
    const variant = (value: string, index: number, on: boolean) => {
      const component = graph.createNode('COMPONENT', set.id, {
        name: `State=${value}`,
        x: 20 + index * 90,
        y: 20,
        width: 56,
        height: 32,
        cornerRadius: 16,
        fills: on ? solid(0.2, 0.6, 1) : solid(0.8, 0.8, 0.85),
        componentPropertyValues: { State: value }
      })
      graph.createNode('ELLIPSE', component.id, {
        name: 'Knob',
        x: on ? 28 : 4,
        y: 4,
        width: 24,
        height: 24,
        fills: solid(1, 1, 1)
      })
      return component
    }
    variant('On', 0, true)
    const off = variant('Off', 1, false)
    const instance = graph.createInstance(off.id, pageId, { x: 120, y: 260 })!
    store.select([set.id])
    store.requestRender()
    return instance.id
  })
  const section = page.locator('section[aria-label="Behaviour"]')
  await field(page, 'add-behaviour').click()
  await page.getByRole('option', { name: /Switch/ }).click()
  await choose(page, section.getByRole('combobox', { name: 'Checked' }), 'State')
  await page.getByTestId('behaviour-add-transition').click()
  const duration = page.getByTestId('behaviour-transition-duration')
  await number(page, duration, 250)
  await expect(duration).toContainText('250')
  await section.getByRole('button', { name: /Duration: Use a variable/ }).click()
  await page.getByRole('option', { name: /^Fast/ }).click()
  await section.getByRole('button', { name: /Easing: Use a variable/ }).click()
  await page.getByRole('option', { name: /^Standard/ }).click()
  const transition = async () => {
    const { screen } = await preview(page, instanceId)
    return screen.locator('[data-layer="Knob"]').evaluate((el: HTMLElement) =>
      [el.style.transitionDuration, el.style.transitionTimingFunction])
  }
  expect(await transition()).toEqual(['150ms', 'linear'])
  await page.getByRole('button', { name: 'Exit preview' }).click()
  await page.evaluate(id => window.design.select([id]), instanceId)
  await choose(page, page.locator('[data-variable-mode-row]').getByRole('combobox'), 'Reduced')
  expect(await transition()).toEqual(['0ms', 'ease-in'])
})

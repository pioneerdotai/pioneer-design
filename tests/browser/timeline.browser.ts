import type { Locator, Page } from '@playwright/test'
import type { Keyframe } from '@open-pencil/scene-graph/motion'
import { canvas, drag, expect, field, frame, number, test } from './fixture'

async function scene(page: Page) {
  const ids = await page.evaluate(() => {
    const ed = window.design
    const graph = ed.graph
    const at = (time: number, value: number): Keyframe => ({
      time, value: { type: 'FLOAT', value }, easing: { easing: 'LINEAR' },
    })
    const art = graph.createNode('FRAME', ed.state.currentPageId, {
      name: 'Hero', width: 500, height: 340, x: 100, y: 80,
      timeline: { duration: 3, loop: true, autoplay: true, muted: false },
    })
    const card = graph.createNode('RECTANGLE', art.id, {
      name: 'Card', width: 120, height: 80, x: 40, y: 40,
      fills: [{ type: 'SOLID', color: { r: 0, g: 0.4, b: 1, a: 1 }, visible: true, opacity: 1 }],
      keyframeTracks: {
        'motion/translationX': { operation: 'OFFSET', keyframes: [at(0, 0), at(1, 160), at(3, 300)] },
      },
    })
    const dot = graph.createNode('ELLIPSE', art.id, {
      name: 'Dot', x: 300, y: 200, width: 60, height: 60,
      fills: [{ type: 'SOLID', color: { r: 1, g: 0.4, b: 0, a: 1 }, visible: true, opacity: 1 }],
    })
    Object.assign(ed.state, { panX: 0, panY: 0, zoom: 1 })
    ed.select([art.id])
    ed.requestRender()
    return { art: art.id, card: card.id, dot: dot.id }
  })
  await frame(page)
  return ids
}

const timeline = (page: Page) => page.getByTestId('motion-timeline')
const panel = (page: Page) => page.getByTestId('motion-panel')
const playhead = (page: Page) => page.getByTestId('motion-timeline-playhead')
const keys = (page: Page) => timeline(page).locator('[data-slot=keyframe]')
const time = (page: Page) => page.evaluate(() => window.design.state.motionPlayhead?.time)
async function openMotion(page: Page) {
  const ids = await scene(page)
  await page.getByTestId('properties-tab-motion').click()
  await expect(timeline(page)).toBeVisible()
  await expect(panel(page)).toBeVisible()
  return ids
}

async function center(target: Locator) {
  const box = (await target.boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

test('MO-01 Zoom, select, step and leave the frame timeline', async ({ page }) => {
  const { card } = await openMotion(page)
  const rows = timeline(page).getByRole('treeitem')
  await expect(rows).toHaveCount(2)
  await rows.first().getByText('Card').click()
  await expect.poll(() => page.evaluate(() => [...window.design.state.selectedIds])).toEqual([card])
  const spacing = async () => (await center(keys(page).nth(2))).x - (await center(keys(page).nth(1))).x
  const before = await spacing()
  await timeline(page).getByRole('button', { name: 'Zoom in' }).click()
  await expect.poll(spacing).toBeGreaterThan(before)
  await timeline(page).getByRole('button', { name: 'Zoom out' }).click()
  await timeline(page).getByRole('button', { name: 'Timeline settings' }).click()
  await number(page, page.getByTestId('motion-timeline-duration'), 4000)
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('motion-timeline-duration')).toBeHidden()
  await expect.poll(() => page.evaluate(() => [...window.design.state.selectedIds])).toEqual([card])
  await expect(playhead(page)).toHaveAttribute('aria-valuemax', '4')
  await playhead(page).press('Home')
  for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowRight')
  expect(await time(page)).toBeCloseTo(0.1)
  await expect(page.getByTestId('motion-timeline-timecode')).toContainText('00:00:100')
  const add = timeline(page).getByRole('button', { name: 'Add keyframe at playhead' })
  await add.click()
  await expect(keys(page)).toHaveCount(4)
  await expect(add).toBeDisabled()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(keys(page)).toHaveCount(3)
  await page.getByRole('tab', { name: 'Design', exact: true }).click()
  await expect(timeline(page)).toBeHidden()
  expect(await time(page)).toBeUndefined()
})

test('MO-02 Key a field and a canvas move, retime, undo and cancel a drag', async ({ page }) => {
  const { card, dot } = await openMotion(page)
  const times = (id: string, address: string) => page.evaluate(({ id, address }) =>
    window.design.graph.getNode(id)?.keyframeTracks['motion/' + address]?.keyframes.map(k => k.time), { id, address })
  await timeline(page).getByText('Card').click()
  await timeline(page).getByRole('button', { name: 'Next keyframe' }).click()
  expect(await time(page)).toBe(1)
  await number(page, panel(page).locator('[data-property=rotation]'), 45)
  await expect.poll(() => times(card, 'rotation')).toEqual([0, 1])
  const middle = keys(page).nth(1)
  const start = await center(middle)
  await drag(page, start.x, start.y, 60, 0)
  expect((await times(card, 'translationX'))![1]).toBeGreaterThan(1)
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => times(card, 'translationX')).toEqual([0, 1, 3])
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(start.x + 45, start.y, { steps: 6 })
  expect((await center(middle)).x).toBeGreaterThan(start.x + 25)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  expect(await times(card, 'translationX')).toEqual([0, 1, 3])
  expect(await page.evaluate(() => [...window.design.state.selectedIds])).toEqual([card])
  await page.getByRole('treeitem', { name: /Dot/ }).click()
  await frame(page)
  const area = (await canvas(page).boundingBox())!
  await drag(page, area.x + 430, area.y + 310, 0, 40)
  await expect.poll(() => times(dot, 'translationY')).toEqual([0, 1])
  expect(await page.evaluate(id => window.design.graph.getNode(id)?.y, dot)).toBe(200)
})

test('MO-03 A segment curve changes the position halfway between its keys', async ({ page }) => {
  await openMotion(page)
  await timeline(page).locator('[data-slot=segment]').first().click()
  await playhead(page).press('Home')
  for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowRight')
  expect(await time(page)).toBeCloseTo(0.5)
  const x = panel(page).locator('[data-property=x] [data-slot=number]')
  await expect(x).toHaveText('120')
  await panel(page).getByTestId('easing-field').click()
  const curve = page.getByTestId('easing-bezier')
  await curve.fill('0.42, 0, 1, 1')
  await curve.press('Enter')
  await page.keyboard.press('Escape')
  await expect.poll(async () => Number(await x.innerText())).toBeCloseTo(90.46, 0)
  expect(await time(page)).toBeCloseTo(0.5)
})

test('MO-04 Add a preset, set its timing and drag its bar, then reopen', async ({ page, doc }) => {
  const { dot } = await openMotion(page)
  await timeline(page).getByText('Card').click()
  await page.getByRole('treeitem', { name: /Dot/ }).click()
  await page.getByTestId('motion-add-preset').click()
  await page.getByRole('option', { name: 'Rotation' }).click()
  const list = panel(page).getByRole('region', { name: 'Animations' })
  await expect(list.getByRole('button', { name: 'Rotation', exact: true })).toBeVisible()
  await expect(list.getByText('No animations on this layer')).toBeHidden()
  await number(page, page.getByTestId('motion-preset-delay'), 400)
  await number(page, page.getByTestId('motion-preset-duration'), 800)
  const preset = () => page.evaluate(id => window.design.graph.getNode(id)?.motionPresets[0], dot)
  await expect.poll(preset).toMatchObject({ kind: 'rotation', offset: 0.4, settings: { duration: 0.8 } })
  const bar = await center(timeline(page).locator('[data-slot=preset]'))
  await drag(page, bar.x, bar.y, 50, 0)
  const moved = (await preset())!
  expect(moved.offset).toBeGreaterThan(0.4)
  expect(moved.settings.duration).toBe(0.8)
  await list.getByRole('button', { name: 'Remove animation' }).click()
  await expect(list.getByText('No animations on this layer')).toBeVisible()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(list.getByRole('button', { name: 'Rotation', exact: true })).toBeVisible()
  await expect(page.getByText('Saved', { exact: true }).first()).toBeVisible()
  await doc.reopen()
  await expect.poll(preset).toEqual(moved)
})

test('MO-05 Page preview pauses, resumes and restarts its animation', async ({ page }) => {
  const { art } = await scene(page)
  await page.getByTestId('editor-start-preview').click()
  const toggle = field(page, 'preview-motion')
  const elapsed = () => page.evaluate(id => window.design.playTimelineTime(id) ?? 0, art)
  await expect(toggle).toHaveAccessibleName('Pause motion')
  await expect.poll(elapsed).toBeGreaterThan(0.45)
  await toggle.click()
  await expect(toggle).toHaveAccessibleName('Play motion')
  const held = await elapsed()
  await frame(page)
  expect(await elapsed()).toBe(held)
  await toggle.click()
  await expect.poll(elapsed).toBeGreaterThan(held)
  await field(page, 'preview-reset').click()
  await expect.poll(elapsed).toBeLessThan(held)
  await expect(toggle).toHaveAccessibleName('Pause motion')
})

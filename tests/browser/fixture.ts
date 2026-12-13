import { readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { expect, test as base, type Frame, type Locator, type Page } from '@playwright/test'
import type { EditorStore } from '../../src/components/editor/context/document-editor'
import { editorDefaults } from '../../src/shared/editor-preferences'

declare global {
  interface Window { design: EditorStore }
}

// The server advertises its own loopback port. Never reuse a developer's running app.
const url = () => process.env.DESIGN_TEST_URL!

async function waitForEditor(page: Page | Frame) {
  await expect(page.getByTestId('canvas-element').first()).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText('Saved', { exact: true }).first()).toBeVisible({ timeout: 25_000 })
  await expect(page.getByTestId('canvas-preparation')).toHaveCount(0)
  // Only the test page gets this handle. Use it for scene setup and assertions.
  await page.getByTestId('canvas-element').first().evaluate(element => {
    const vue = element as unknown as { __vueParentComponent: { provides: Record<symbol, unknown> } }
    let scope = vue.__vueParentComponent.provides
    while (scope) {
      const key = Object.getOwnPropertySymbols(scope).find(s => s.description === 'design-document-editor')
      if (key) {
        window.design = scope[key] as EditorStore
        return
      }
      scope = Object.getPrototypeOf(scope)
    }
    throw new Error('Cannot find the Design editor for this canvas')
  })
}

export const test = base.extend<{ doc: { reopen: (target?: Page) => Promise<void> } }>({
  doc: [async ({ page, request }, use) => {
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    // A failed worker can still produce a valid document by blocking the UI thread.
    page.on('console', message => {
      if (/Worker parsing failed|Failed to resolve component:/.test(message.text())) errors.push(message.text())
    })
    const title = 'Test-' + randomUUID()
    const prefs = await request.patch(url() + 'api/icon-preferences', {
      data: { ...editorDefaults, onlineFonts: false, layerLayout: null, fontProviders: { ...editorDefaults.fontProviders, fontsource: false } },
    })
    await expect(prefs).toBeOK()
    await expect(await request.post(url() + 'api/documents?title=' + title)).toBeOK()
    async function reopen(target = page) {
      await target.goto(url(), { waitUntil: 'domcontentloaded' })
      await target.getByRole('button', { name: 'Open ' + title, exact: true }).click({ timeout: 30_000 })
      await waitForEditor(target)
    }
    await reopen()
    await use({ reopen })
    expect(errors, 'Browser errors').toEqual([])
  }, { auto: true }],
})

export { expect, waitForEditor }
export const canvas = (page: Page) => page.getByTestId('canvas-element').first()
export const field = (page: Page, key: string) => page.locator('[data-property="' + key + '"]')

export async function view(page: Page, name: RegExp) {
  await page.locator('nav').getByText('View', { exact: true }).click()
  await page.getByRole('menuitem', { name }).first().click()
}

export async function choose(page: Page, trigger: Locator, name: string) {
  await trigger.click()
  await page.getByRole('option', { name, exact: true }).click()
}

export async function number(page: Page, control: Locator, value: number) {
  await control.dblclick()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type(String(value))
  await page.keyboard.press('Enter')
}

export async function drag(page: Page, x: number, y: number, dx: number, dy: number) {
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx, y + dy, { steps: 6 })
  await page.mouse.up()
}

export async function downloadFig(page: Page) {
  await page.locator('nav').getByText('File', { exact: true }).click()
  await page.getByRole('menuitem', { name: /Download as/ }).hover()
  const download = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: 'FIG', exact: true }).click()
  return (await download).path()
}

export async function importFig(page: Page, path: string) {
  await page.goto(url(), { waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: /^Open Test-/ }).first().waitFor()
  await page.locator('input[type=file]').setInputFiles({ name: 'Import.fig', mimeType: 'application/octet-stream', buffer: await readFile(path) })
  await waitForEditor(page)
}

export async function frame(page: Page) {
  await page.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))))
}

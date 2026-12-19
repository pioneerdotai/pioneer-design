import type { Page } from '@playwright/test'
import type { ServerMessage } from '../../src/shared/collaboration'
import { canvas, drag, expect, test as base, view } from './fixture'

// The isolated server has a single development user. These are independent WebSocket sessions.
const test = base.extend<{ peer: Page }>({
  peer: async ({ context, doc }, use) => {
    const peer = await context.newPage()
    const errors: string[] = []
    peer.on('pageerror', error => errors.push(error.message))
    try {
      await peer.setViewportSize({ width: 1300, height: 880 })
      await doc.reopen(peer)
      await use(peer)
      expect(errors).toEqual([])
    } finally {
      await peer.close()
    }
  },
})

const row = (page: Page, index: number) => page.getByTestId('pages-row').nth(index)
const peerAvatar = (page: Page, index: number) => row(page, index).getByTestId('page-presence').getByRole('img')
const follow = (page: Page) => page.getByRole('group', { name: 'Participants' }).getByRole('button', { name: 'Follow Local user', exact: true })
const viewport = (page: Page) => page.evaluate(() => {
  const { state, getViewportSize } = window.design
  const { width, height } = getViewportSize()
  return [state.currentPageId, state.zoom, Math.round((width / 2 - state.panX) / state.zoom),
    Math.round((height / 2 - state.panY) / state.zoom)]
})

test('CO-01 A wide profile photo keeps the same square header badge as the initials', async ({ page, doc }) => {
  const participants = page.getByRole('group', { name: 'Participants' })
  const badge = participants.getByRole('img', { name: /· You$/ })
  await expect(badge).toHaveText('L')
  const initial = (await badge.boundingBox())!
  expect(initial.width).toBe(initial.height)

  // Give the local session a profile ID so the SDK requests a photo without a Pioneer host.
  const id = 'a'.repeat(21)
  await page.routeWebSocket(/collaboration/, socket => {
    const server = socket.connectToServer()
    server.onMessage(message => {
      const data: ServerMessage = JSON.parse(message.toString())
      if (data.type === 'sync' || data.type === 'presence') {
        for (const person of data.participants) person.userId = id
      }
      socket.send(JSON.stringify(data))
    })
  })
  await page.route('**/_pioneer/profiles/resolve', route => route.fulfill({
    json: { profiles: [{ type: 'human', id, display_name: 'Alex', nickname: 'alex', avatar_revision: 'b'.repeat(64) }] },
  }))
  await page.route('**/_pioneer/profiles/human/*/avatar/*', route => route.fulfill({
    contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="320"><rect width="640" height="320" fill="teal"/></svg>',
  }))
  await doc.reopen()
  await expect(badge.locator('img')).toBeVisible()
  await expect(badge).toHaveAccessibleName('Alex · You')
  expect(await badge.boundingBox()).toMatchObject({ width: initial.width, height: initial.height })
  await badge.hover()
  await expect(page.getByRole('tooltip')).toHaveText('Alex · You')
})

test('CO-01 Page avatars and names follow the other session even away from the canvas', async ({ page, peer }) => {
  await expect(peerAvatar(peer, 0)).toBeVisible()
  await page.getByTestId('pages-add').click()
  await expect(row(page, 1)).toHaveAttribute('data-active', 'true')
  await expect(row(peer, 0)).toHaveAttribute('data-active', 'true')
  for (const [client, index] of [[page, 0], [peer, 1]] as const) {
    const avatar = peerAvatar(client, index)
    await expect(avatar).toHaveAccessibleName('Local user')
    await avatar.hover()
    await expect(client.getByTestId('page-presence-card')).toContainText('Local user')
    await expect(peerAvatar(client, 1 - index)).toHaveCount(0)
  }
  await page.getByTestId('page-presence-card').getByRole('button', { name: 'Follow Local user' }).click()
  await expect(page.getByTestId('following')).toBeVisible()
  await expect(peerAvatar(peer, 0)).toBeVisible()
  await expect(peerAvatar(peer, 1)).toHaveCount(0)
  await page.close()
  await expect(peer.getByTestId('page-presence')).toHaveCount(0)
})

test('CO-02 Follow page, zoom and pan, take control back and handle the peer leaving', async ({ page, peer }) => {
  await peer.getByTestId('pages-add').click()
  await expect(peerAvatar(page, 1)).toBeVisible()
  await follow(page).click()
  const banner = page.getByTestId('following')
  await expect(banner).toContainText('Following Local user')
  await expect.poll(() => viewport(page)).toEqual(await viewport(peer))
  await canvas(peer).hover({ position: { x: 230, y: 172 } })
  await peer.keyboard.down('Control')
  await peer.mouse.wheel(0, -6)
  await peer.keyboard.up('Control')
  await expect.poll(() => peer.evaluate(() => window.design.state.zoom)).toBeGreaterThan(1)
  await expect.poll(() => viewport(page)).toEqual(await viewport(peer))
  const beforePan = await viewport(peer)
  await peer.mouse.wheel(0, 140)
  await expect.poll(() => viewport(peer)).not.toEqual(beforePan)
  await expect.poll(() => viewport(page)).toEqual(await viewport(peer))
  await row(peer, 0).getByTestId('pages-item').click()
  await expect(row(page, 0)).toHaveAttribute('data-active', 'true')
  await banner.getByRole('button', { name: 'Stop following' }).click()
  await expect(banner).toBeHidden()
  await row(page, 1).getByTestId('pages-item').click()
  await canvas(peer).hover()
  await peer.mouse.wheel(0, 150)
  await expect(row(page, 1)).toHaveAttribute('data-active', 'true')
  await follow(page).click()
  await expect(row(page, 0)).toHaveAttribute('data-active', 'true')
  await canvas(page).hover()
  await page.mouse.wheel(0, 80)
  await expect(banner).toBeHidden()
  await follow(page).click()
  await expect(banner).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(banner).toBeHidden()
  await follow(page).click()
  await expect(banner).toBeVisible()
  await peer.close()
  await expect(banner).toBeHidden()
  await expect(follow(page)).toHaveCount(0)
})

test('CO-03 Hide and restore remote cursors while edits still travel both ways', async ({ page, peer }) => {
  const cursors = () => page.evaluate(() => window.design.state.presenceCursors.map(p => p.name))
  await canvas(peer).hover({ position: { x: 181, y: 207 } })
  await expect.poll(cursors).toEqual(['Local user'])
  await view(page, /Multiplayer cursors/)
  await expect.poll(cursors).toEqual([])
  await peer.keyboard.press('r')
  const area = (await canvas(peer).boundingBox())!
  await drag(peer, area.x + 210, area.y + 250, 95, 73)
  const id = await peer.evaluate(() => window.design.getSelectedNode()?.id)
  expect(id).toBeTruthy()
  await expect.poll(() => page.evaluate(id => window.design.graph.getNode(id!)?.type, id)).toBe('RECTANGLE')
  expect(await cursors()).toEqual([])
  await page.getByTestId('pages-add').click()
  await expect(row(peer, 1)).toBeVisible()
  await row(page, 0).getByTestId('pages-item').click()
  await expect(peerAvatar(page, 0)).toBeVisible()
  expect(await cursors()).toEqual([])
  await view(page, /Multiplayer cursors/)
  await expect.poll(cursors).toEqual(['Local user'])
})

test('QA-02 An older draft cannot overwrite a collaborator’s status changes', async ({ page, peer }) => {
  for (const client of [page, peer]) {
    await client.getByTestId('statuses-section').getByRole('button', { name: /Edit statuses/ }).click()
    if (client === page) {
      // Keep the name field focused. No Enter or blur before the remote edit.
      await client.getByTestId('status-state-row').first().getByRole('textbox', { name: 'Name' }).fill('My change')
    } else {
      await client.getByTestId('status-new').fill('Peer change')
      await client.getByRole('button', { name: 'Add status', exact: true }).click()
    }
    await expect(client.getByTestId('statuses-apply')).toBeEnabled()
  }
  await peer.getByTestId('statuses-apply').click()
  await expect(page.getByText(/Statuses changed while you were editing/)).toBeVisible()
  await expect(page.getByTestId('statuses-apply')).toBeDisabled()
  await expect(page.getByTestId('status-state-row').first().getByRole('textbox', { name: 'Name' })).toHaveValue('My change')
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByTestId('status-state-row').last().getByRole('textbox', { name: 'Name' })).toHaveValue('Peer change')
})

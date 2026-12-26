import { expect, test } from '@playwright/test'
import type { AdminStats } from 'shared'

test('開催状態に応じて導線の色とキーボード操作が切り替わる', async ({ page }) => {
  let open = false
  await page.route('**/api/venue/status', route => route.fulfill({
    json: { isOpen: open, pinEnabled: false, commentsPaused: false },
  }))
  await page.routeWebSocket('**/ws/public', () => {})
  await page.goto('/')

  const presenter = page.getByRole('button', { name: '登壇者', exact: true })
  await expect(presenter).toBeDisabled()
  const disabledColor = await presenter.evaluate(button => getComputedStyle(button).color)
  await presenter.evaluate((button: HTMLButtonElement) => button.click())
  await expect(page.getByRole('dialog')).toHaveCount(0)

  open = true
  await page.reload()
  await expect(presenter).toBeEnabled()
  await expect(presenter).toHaveCSS('color', 'rgb(34, 34, 34)')
  expect(disabledColor).not.toBe('rgb(34, 34, 34)')
  await expect(presenter.locator('[aria-hidden="true"] svg')).toHaveCSS('width', '32px')
  await presenter.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toBeVisible()
  const macNotice = page.getByRole('dialog', { name: 'macOSをご利用の方へ' })
  if (await macNotice.isVisible()) {
    await macNotice.getByRole('button', { name: 'ブラウザのまま続ける' }).click()
  }
  const entryConfirm = page.getByRole('dialog', { name: '発表者入室の確認' })
  await entryConfirm.getByRole('button', { name: 'キャンセル' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('設定のチェックボックスと保存ボタンをキーボードで操作できる', async ({ page }) => {
  await page.goto('/capture-test')
  const method = page.getByRole('radio', { name: '会場のスクリーンに映す' })
  await method.focus()
  await page.keyboard.press('Space')
  await expect(method).toBeChecked()
  await page.getByRole('button', { name: '次へ', exact: true }).click()
  const settings = page.getByRole('button', { name: '詳細設定' })
  await expect(settings.locator('[aria-hidden="true"] svg')).toHaveCSS('width', '18px')
  await settings.click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('画質').selectOption({ index: 1 })
  const checkbox = dialog.locator('#hide-cursor')
  const checked = await checkbox.isChecked()
  await checkbox.focus()
  await page.keyboard.press('Space')
  await expect(checkbox).toBeChecked({ checked: !checked })
  await dialog.getByRole('button', { name: '保存', exact: true }).click()
  await expect(dialog).toHaveCount(0)
})

test('入場PINを入力してからコメントを送信できる', async ({ page }) => {
  const venue = { isOpen: true, pinEnabled: true, commentsPaused: false }
  let admitted = false
  await page.route('**/api/venue/status', route => route.fulfill({ json: venue }))
  await page.route('**/api/turnstile', route => route.fulfill({ json: { enabled: false } }))
  await page.route('**/api/venue/session', route => route.fulfill({
    json: { ...venue, admitted, requiresPin: !admitted },
  }))
  await page.route('**/api/venue/enter', async route => {
    expect(route.request().postDataJSON()).toEqual({ pin: '123456' })
    admitted = true
    await route.fulfill({ json: { code: 'OK' } })
  })
  await page.routeWebSocket('**/ws/public', () => {})
  await page.routeWebSocket('**/ws/participant', socket =>
    socket.send(JSON.stringify({ type: 'venue.updated', ...venue })),
  )
  await page.route('**/api/comments', async route => {
    expect(route.request().postDataJSON()).toEqual({ text: 'テストコメント' })
    await route.fulfill({ status: 201, json: {} })
  })

  await page.goto('/')
  await page.getByRole('button', { name: 'コメント場' }).click()
  const entry = page.getByRole('button', { name: '入場する' })
  await expect(entry).toBeDisabled()
  await page.getByLabel('入場用PIN（半角数字6桁）').fill('123456')
  await entry.click()

  const send = page.getByRole('button', { name: '送信', exact: true })
  await expect(send).toBeDisabled()
  await page.getByRole('textbox', { name: 'コメント', exact: true }).fill('テストコメント')
  await expect(send.locator('[aria-hidden="true"] svg')).toHaveCount(1)
  await send.click()
  await expect(page.getByText('送信完了！')).toBeVisible()
})

test('ログイン画面でパスワードと共同ホスト用PINを入力できる', async ({ page }) => {
  await page.route('**/api/operator/prepare', route => route.fulfill({ status: 204 }))
  await page.route('**/api/turnstile', route => route.fulfill({ json: { enabled: false } }))
  await page.goto('/admin/login')
  const login = page.getByRole('button', { name: 'ログイン', exact: true })
  await expect(login).toBeDisabled()
  await page.getByLabel('ユーザー名').fill('test-user')
  await page.getByLabel('パスワード', { exact: true }).fill('test-password')
  await expect(login).toBeEnabled()

  await page.getByRole('button', { name: '共同ホスト', exact: true }).click()
  await expect(login).toBeDisabled()
  await page.getByLabel('共同ホスト用PIN（半角英数字12文字）').fill('abcd2345efgh')
  await expect(login).toBeEnabled()
})

test('管理画面の開催操作とタブをキーボードで確認できる', async ({ page }) => {
  const stats: AdminStats = {
    role: 'admin',
    identity: { id: 'test-admin', name: 'テスト管理者', username: 'test-admin' },
    observedAt: '2026-12-26T00:00:00Z',
    coHostExpiresAt: null,
    venue: { isOpen: false, pinEnabled: true, commentsPaused: false, accessVersion: 1, openedAt: null, revision: 1 },
    connections: { public: 0, participant: 0, presenter: 0, admin: 1, operator: 0, cohost: 0, total: 1 },
    presenter: { state: 'vacant' },
    commentCount: 0,
  }
  await page.route('**/api/admin/stats', route => route.fulfill({ json: stats }))
  await page.routeWebSocket('**/ws/admin', socket =>
    socket.send(JSON.stringify({ type: 'admin.stats', stats })),
  )
  await page.goto('/admin')
  const start = page.getByRole('button', { name: '開催開始' })
  await expect(start.locator('[aria-hidden="true"] svg')).toHaveCount(1)
  await start.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByText('適用後に開催開始')).toBeVisible()

  const general = page.getByRole('tab', { name: '全般' })
  await general.focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('tab', { name: '招待', selected: true })).toBeFocused()
  await expect(page.getByRole('button', { name: '登壇者用のURLをコピー' })).toBeEnabled()
  await expect(page.getByRole('button', { name: '登壇者用の招待文をコピー' })).toBeDisabled()
})

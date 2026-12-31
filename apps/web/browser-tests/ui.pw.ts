import { expect, test } from '@playwright/test'
import type { AdminStats } from 'shared'

test('一般ページで遷移やフォーカス復帰時にロールを再確認する', async ({ page }) => {
  let role = 'guest'
  let statsRequests = 0
  await page.route('**/api/admin/stats', route => {
    statsRequests++
    return route.fulfill({ status: 401 })
  })
  await page.route('**/api/auth/role', route => role === 'offline'
    ? route.abort()
    : route.fulfill({ json: { role } }))
  await page.goto('/pub/how')
  const badge = page.locator('.role-badge')
  await expect(badge).toHaveAttribute('data-role', 'guest')

  role = 'cohost'
  await page.getByRole('button', { name: 'トップに戻る' }).click()
  await expect(badge).toHaveAttribute('data-role', 'cohost')

  role = 'conflict'
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(badge).toHaveAttribute('data-role', 'conflict')

  role = 'offline'
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(badge).toHaveAttribute('data-role', 'unverified')
  expect(statsRequests).toBe(0)
})

test('使い方の各タブから対応するWikiガイドを開ける', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/pub/how')
  for (const [tab, label] of [
    ['参加者', '参加者向けガイド'],
    ['登壇者', '登壇者向けガイド'],
    ['管理者', '管理者向けガイド'],
    ['アプリの詳細', '利用ガイド'],
  ]) {
    await page.getByRole('tab', { name: tab, exact: true }).click()
    const guide = page.getByRole('link', { name: `Wikiの${label}（別タブで開く）` })
    await expect(guide).toBeVisible()
    await expect(guide).toHaveAttribute('href', /^https:\/\/outline-wiki\.pitamai\.com\/s\//)
    await expect(guide).toHaveAttribute('target', '_blank')
  }
  await page.getByRole('tab', { name: '登壇者', exact: true }).click()
  const macGuide = page.getByRole('group', { name: 'Macで登壇する場合（PWA）' })
  await expect(macGuide.getByText(/Dockに追加/)).toBeVisible()
  const pwaLink = macGuide.getByRole('link', { name: 'WikiのPWA利用ガイド（別タブで開く）' })
  await expect(pwaLink).toHaveAttribute('href', /\/doc\/pwa-tiJZ7yUdC8$/)
  await expect(pwaLink).toHaveAttribute('target', '_blank')
  await page.getByRole('button', { name: 'トップに戻る' }).click()
  await expect(page).toHaveURL(/\/$/)
})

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
  let posts = 0
  await page.route('**/api/comments', async route => {
    expect(route.request().postDataJSON()).toEqual({ text: 'テストコメント' })
    posts++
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
  const comment = page.getByRole('textbox', { name: 'コメント', exact: true })
  await comment.fill('テスト')
  await comment.press('Shift+Enter')
  await expect(comment).toHaveValue('テスト\n')
  await comment.fill('テストコメント')
  await expect(send.locator('[aria-hidden="true"] svg')).toHaveCount(1)
  await comment.dispatchEvent('keydown', { key: 'Enter', isComposing: true })
  await expect(comment).toHaveValue('テストコメント')
  expect(posts).toBe(0)
  await comment.press('Enter')
  await expect(page.getByText('送信完了！')).toBeVisible()
  expect(posts).toBe(1)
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

const adminStats: AdminStats = {
  role: 'admin',
  identity: { id: 'test-admin', name: 'テスト管理者', username: 'test-admin' },
  observedAt: '2026-12-26T00:00:00Z',
  coHostExpiresAt: null,
  venue: { isOpen: false, pinEnabled: true, commentsPaused: false, accessVersion: 1, openedAt: null, revision: 1 },
  connections: { public: 0, participant: 0, presenter: 0, admin: 1, operator: 0, cohost: 0, total: 1 },
  presenter: { state: 'vacant' },
  commentCount: 0,
}

test('管理画面でログインとログアウト後にロール表示が更新される', async ({ page }) => {
  let signedIn = false
  await page.route('**/api/operator/prepare', route => route.fulfill({ status: 204 }))
  await page.route('**/api/auth/sign-in/username', route => {
    signedIn = true
    return route.fulfill({ json: {} })
  })
  await page.route('**/api/auth/sign-out', route => {
    signedIn = false
    return route.fulfill({ json: {} })
  })
  await page.route('**/api/admin/stats', route => signedIn
    ? route.fulfill({ json: adminStats })
    : route.fulfill({ status: 401 }))
  await page.routeWebSocket('**/ws/admin', () => {})

  await page.goto('/admin')
  const badge = page.locator('.role-badge')
  await expect(page).toHaveURL(/\/admin\/login$/)
  await expect(badge).toHaveAttribute('data-role', 'guest')
  await page.getByLabel('ユーザー名').fill('tester')
  await page.getByLabel('パスワード', { exact: true }).fill('test-password')
  await page.getByRole('button', { name: 'ログイン', exact: true }).click()
  await expect(page).toHaveURL(/\/admin$/)
  await expect(badge).toHaveAttribute('data-role', 'admin')
  await page.getByRole('button', { name: 'ログアウト', exact: true }).click()
  await page.getByRole('dialog', { name: 'ログアウト' })
    .getByRole('button', { name: 'ログアウト', exact: true }).click()
  await expect(page).toHaveURL(/\/admin\/login$/)
  await expect(badge).toHaveAttribute('data-role', 'guest')
})

test('管理画面の開催操作とタブをキーボードで確認できる', async ({ page }) => {
  const stats = adminStats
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

for (const role of ['admin', 'operator', 'cohost'] as const) {
  test(`${role}のアカウントIDの表示とコピー`, async ({ page }) => {
    const id = role === 'admin' ? 'admin' : '01234567-89ab-4cde-8fab-0123456789ab'
    const stats: AdminStats = {
      ...adminStats, role,
      identity: role === 'cohost' ? undefined : { ...adminStats.identity!, id },
    }
    await page.setViewportSize({ width: 320, height: 720 })
    await page.route('**/api/admin/stats', route => route.fulfill({ json: stats }))
    await page.route('**/api/admin/sessions', route => route.fulfill({ json: [] }))
    await page.routeWebSocket('**/ws/admin', () => {})
    await page.goto('/admin')
    const tab = page.getByRole('tab', { name: 'アカウント' })
    if (role === 'cohost') {
      await expect(page.getByRole('tab', { name: '全般' })).toBeVisible()
      await expect(tab).toHaveCount(0)
      return
    }
    await tab.click()
    if (role === 'operator') await expect(page.getByRole('tab', { name: '運営者', exact: true })).toHaveCount(0)
    const group = page.getByRole('group', { name: 'ユーザーID' })
    const displayedId = group.getByText(id, { exact: true })
    await expect(displayedId).toBeVisible()
    const bounds = (await displayedId.boundingBox())!
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(320)
    const copy = group.getByRole('button', { name: 'ユーザーIDをコピー' })
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async (value: string) => sessionStorage.setItem('copied-id', value) },
      })
    })
    await copy.click()
    await expect(group.getByRole('status')).toHaveText('ユーザーIDをコピーしました。')
    expect(await page.evaluate(() => sessionStorage.getItem('copied-id'))).toBe(id)
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: async () => { throw new DOMException('コピー拒否', 'NotAllowedError') } },
      })
    })
    await copy.click()
    await expect(group.getByRole('status')).toHaveText('ユーザーIDを選択して手動でコピーしてください。')
  })
}

test('管理者が運営者一覧から選んだ運営者のUUIDをコピーできる', async ({ page }) => {
  const users = [
    { id: '01234567-89ab-4cde-8fab-0123456789ab', username: 'first', banned: false },
    { id: 'fedcba98-7654-4321-8abc-fedcba987654', username: 'second', banned: true },
  ].map(user => ({ ...user, name: '運営担当', createdAt: adminStats.observedAt }))
  await page.setViewportSize({ width: 320, height: 720 })
  await page.route('**/api/admin/stats', route => route.fulfill({ json: adminStats }))
  await page.route('**/api/admin/operators', route => {
    const { query } = route.request().postDataJSON() as { query: string }
    return route.fulfill({
      json: { users: query ? users.filter(user => user.id === query) : users, more: false, invitations: [], resets: [] },
    })
  })
  await page.routeWebSocket('**/ws/admin', () => {})
  await page.goto('/admin')
  await page.getByRole('tab', { name: '運営者', exact: true }).click()
  for (const user of users) {
    const id = page.getByText(user.id, { exact: true })
    await expect(id).toBeVisible()
    const bounds = (await id.boundingBox())!
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(320)
  }
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (value: string) => sessionStorage.setItem('copied-id', value) },
    })
  })
  const copyId = page.getByRole('button', { name: 'secondのユーザーIDをコピー' })
  const search = page.getByRole('button', { name: '検索・更新' })
  await expect(copyId).toHaveCSS('min-height', '26px')
  expect((await copyId.boundingBox())!.height).toBeLessThan((await search.boundingBox())!.height)
  await copyId.click()
  await expect(page.getByText('secondのユーザーIDをコピーしました。')).toBeVisible()
  expect(await page.evaluate(() => sessionStorage.getItem('copied-id'))).toBe(users[1].id)
  await page.getByRole('searchbox', { name: 'ユーザー名・表示名・UUID' }).fill(users[1].id)
  await search.click()
  await expect(page.getByText(users[0].id, { exact: true })).toHaveCount(0)
  await expect(page.getByText(users[1].id, { exact: true })).toBeVisible()
})

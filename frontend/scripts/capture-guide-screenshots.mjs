/**
 * Captures the real Kidversa UI (running `docker compose up`) for the guide.
 *
 * Usage: npm run screenshots:guide
 * Requirements: BASE_URL (default http://localhost:8002), a seeded SA account,
 * and Playwright's Chromium (`npx playwright install chromium`).
 *
 * Data is never touched directly: accounts and session status are changed only
 * through ordinary app screens, and the script restores them at the end.
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const BASE = process.env.BASE_URL ?? 'http://localhost:8002'
const OUT = fileURLToPath(new URL('../public/guide/', import.meta.url))
const SA = { email: 'sa@example.com', password: '@Kidversafun' }
const ADMIN = { email: 'guide.admin@example.com', password: 'Guide123' }
const SESSION = 3
const CHILD = 1
const STID = 3

mkdirSync(OUT, { recursive: true })

const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
page.setDefaultTimeout(15000)

let failures = 0
async function step(name, action) {
  try {
    await action()
    console.log(`OK   ${name}`)
  } catch (error) {
    failures += 1
    console.error(`FAIL ${name}: ${String(error).split('\n')[0]}`)
  }
}
async function shot(name) {
  await page.screenshot({ path: `${OUT}${name}.png` })
}
async function goto(path, target = page) {
  await target.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' })
  await target.waitForTimeout(900)
}
async function login(credentials, { filledShot = false, target = page } = {}) {
  await goto('/login', target)
  await target.getByLabel('Email').fill(credentials.email)
  await target.getByLabel('Kata sandi').fill(credentials.password)
  if (filledShot) await target.screenshot({ path: `${OUT}login.png` })
  await target.getByRole('switch').click()
  await target.getByRole('button', { name: 'Masuk' }).click()
  await target.waitForURL((url) => !url.pathname.includes('/login'))
  await target.waitForTimeout(900)
}
// ---------- SA: public page, dashboard, schools, users ----------

await step('login screenshot + SA sign-in', () => login(SA, { filledShot: true }))

await step('WhatsApp connect modal', async () => {
  await goto('/')
  const badge = page.getByRole('button', { name: /Status WhatsApp/ }).first()
  await badge.waitFor({ state: 'visible' })
  await badge.click()
  await page.locator('.ant-modal').last().waitFor({ state: 'visible' })
  await page.waitForTimeout(500)
  await shot('wa-connect')
  await page.keyboard.press('Escape')
})

await step('school list', async () => {
  await goto('/schools')
  await shot('schools')
})

await step('school switcher', async () => {
  await page.locator('.kv-rail-school').click()
  await shot('school-switcher')
  await page.keyboard.press('Escape')
})

await step('SA users page', async () => {
  await goto('/users')
  await shot('sa-users')
})

await step('create demo admin through the app', async () => {
  await goto('/users')
  const exists = await page.getByText(ADMIN.email, { exact: true }).count()
  if (!exists) {
    await page.getByRole('button', { name: 'Pengguna baru' }).click()
    await page.locator('input#name').fill('Guide Admin')
    await page.locator('input#email').fill(ADMIN.email)
    await page.locator('input#wa_number').fill('081234567890')
    await page.locator('input#password').fill(ADMIN.password)
    await page.locator('.ant-select:has(#role)').click()
    await page.locator('.ant-select-item-option').getByText('Admin', { exact: true }).click()
    await page.getByRole('button', { name: 'Simpan' }).click()
    await page.waitForTimeout(900)
  }
})

// ---------- SA: session setup while it is OPENED ----------

await step('session creation wizard', async () => {
  await goto('/sessions/new')
  await page.locator('.ant-select-selection-search-input').nth(1).click()
  await page.getByText('Siaga Bencana', { exact: true }).last().click()
  await page.getByRole('button', { name: 'Lanjut' }).click()
  await shot('create-session')
})

await step('reopen demo session', async () => {
  await goto(`/sessions/${SESSION}`)
  const status = await page.locator('body').innerText()
  if (status.includes('Dibuka')) return
  await page.getByRole('button', { name: 'Buka sesi' }).click()
  await page.waitForTimeout(1000)
})

await step('SA session detail', async () => {
  await goto(`/sessions/${SESSION}`)
  await shot('sa-session')
  await page.getByText('Kelompok', { exact: true }).first().scrollIntoViewIfNeeded()
  await shot('session-groups')
  await shot('close-session')
})

await step('opened session list', async () => {
  await goto('/sessions')
  await shot('open-session')
})

await step('consent list', async () => {
  await goto(`/consent/${SESSION}`)
  await shot('consent')
})

await step('report participants', async () => {
  await goto(`/reports/${SESSION}/topics/${STID}`)
  await shot('reports')
})

// ---------- Facilitator through SA impersonation ----------

await step('impersonate facilitator', async () => {
  await goto('/users')
  const row = page.locator('tr').filter({ hasText: 'Moch Izzan' })
  await row.getByRole('button', { name: 'Tindakan lain' }).click()
  await page.getByText('Masuk sebagai', { exact: true }).click()
  await page.getByRole('button', { name: /Masuk sebagai/ }).last().click()
  await page.waitForTimeout(1200)
  await page.waitForURL('**/sessions').catch(() => {})
})

await step('facilitator session list', async () => {
  await goto('/sessions')
  await shot('facilitator-sessions')
})

await step('facilitator group card', async () => {
  await goto(`/sessions/${SESSION}`)
  await page.getByText('Kelompok', { exact: true }).first().scrollIntoViewIfNeeded()
  await shot('facilitator-session')
})

await step('assessment page', async () => {
  await goto(`/assessment/${SESSION}/${CHILD}/${STID}`)
  await shot('assessment')
})

await step('assessment note saved', async () => {
  const note = page.locator('textarea').first()
  await note.fill(`Catatan panduan ${Date.now()}`)
  const save = page.getByRole('button', { name: 'Simpan' }).first()
  if (await save.isEnabled()) await save.click()
  await page.waitForTimeout(700)
  await shot('assessment-note')
})

await step('child gallery', async () => {
  await goto(`/sessions/${SESSION}/gallery/children/${CHILD}`)
  await shot('gallery')
})

// ---------- Admin through a normal sign-in ----------

await step('leave impersonation and sign in as admin', async () => {
  await page.getByRole('button', { name: 'Keluar' }).click()
  await page.waitForURL('**/login')
  await page.waitForTimeout(900)
  await login(ADMIN)
})

await step('admin users page', async () => {
  await goto('/users')
  if (page.url().endsWith('/login')) {
    await login(ADMIN)
    await goto('/users')
  }
  await shot('users')
})

// ---------- Restore the demo data ----------

await step('restore session status and remove demo admin', async () => {
  const restore = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  restore.setDefaultTimeout(15000)
  await login(SA, { target: restore })
  await goto(`/sessions/${SESSION}`, restore)
  const close = restore.getByRole('button', { name: 'Tutup sesi' })
  if (await close.count()) {
    await close.click()
    await restore.waitForTimeout(900)
  }

  await goto('/users', restore)
  const row = restore.locator('tr').filter({ hasText: ADMIN.email })
  if (await row.count()) {
    await row.getByRole('button', { name: 'Hapus' }).click()
    await restore.locator('.ant-modal input[type="text"]').last().fill('Guide Admin')
    await restore.getByRole('button', { name: 'Konfirmasi' }).click()
    await restore.waitForTimeout(900)
  }
  await restore.close()
})

console.log(`\nCaptured into ${OUT} with ${failures} failed step(s).`)
await browser.close()
process.exit(failures ? 1 : 0)

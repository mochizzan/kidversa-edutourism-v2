/**
 * FL-03 wizard: one screen, three steps (email → code → new password).
 * The email is sent exactly once and never re-entered; the code is verified by
 * the server before the password step opens; the final POST consumes it.
 */
import { describe, expect, it } from 'vitest'
import { screen, within } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import PasswordResetWizard from './PasswordResetWizard'
import { renderApp } from '../../test/render'
import { server } from '../../test/setup'
import { fail, makeLoginData, ok } from '../../test/handlers'

function happyApi() {
  return [
    http.post('/api/auth/forgot', () => ok({ sent: true })),
    http.post('/api/auth/reset/verify', () => ok({ verified: true })),
    http.post('/api/auth/reset', () => ok({ reset: true })),
  ]
}

/** The segmented input is a labelled group of eight individual textboxes. */
function codeBoxes(): HTMLInputElement[] {
  const group = screen.getByRole('group', { name: 'Kode reset' })
  return within(group).getAllByRole('textbox') as HTMLInputElement[]
}

async function typeCode(user: UserEvent, code: string) {
  const boxes = codeBoxes()
  const characters = code.replace(/\s/g, '').split('')
  for (let index = 0; index < characters.length; index++) {
    await user.type(boxes[index], characters[index])
  }
}

function readCode() {
  return codeBoxes()
    .map((box) => box.value)
    .join('')
}

async function reachCodeStep(user: UserEvent, email = ' Admin@Kidversa.ID ') {
  await user.type(await screen.findByLabelText('Email akun'), email)
  await user.click(screen.getByRole('button', { name: 'Kirim kode' }))
  await screen.findByText(/Kode dikirim ke admin@kidversa.id/)
}

async function reachPasswordStep(user: UserEvent, code = 'AB12CD34') {
  await reachCodeStep(user)
  await typeCode(user, code)
  await user.click(screen.getByRole('button', { name: 'Periksa kode' }))
  await screen.findByLabelText('Kata sandi baru')
}

describe('password reset wizard', () => {
  it('blocks a malformed email without posting', async () => {
    let forgotCalls = 0
    server.use(http.post('/api/auth/forgot', () => (forgotCalls += 1, ok({ sent: true }))))
    const user = userEvent.setup()
    renderApp(<PasswordResetWizard />)

    await user.type(await screen.findByLabelText('Email akun'), 'budi@salah')
    await user.click(screen.getByRole('button', { name: 'Kirim kode' }))

    await screen.findByText('Format email tidak valid.')
    expect(forgotCalls).toBe(0)
  })

  it('opens the code form immediately and posts normalized email, code and new password', async () => {
    let forgot: unknown = null
    let verify: unknown = null
    let reset: unknown = null
    server.use(
      http.post('/api/auth/forgot', async ({ request }) => (forgot = await request.json(), ok({ sent: true }))),
      http.post('/api/auth/reset/verify', async ({ request }) => (verify = await request.json(), ok({ verified: true }))),
      http.post('/api/auth/reset', async ({ request }) => (reset = await request.json(), ok({ reset: true }))),
    )
    const user = userEvent.setup()
    renderApp(<PasswordResetWizard />)

    await reachCodeStep(user)
    // No "go to another page" link and no email input on the code step.
    expect(screen.queryByLabelText('Email akun')).toBeNull()
    expect(screen.queryByText('Buka halaman atur ulang')).toBeNull()

    // Step labels are readable copy, never raw i18n keys.
    const rail = screen.getByRole('list', { name: 'Langkah atur ulang kata sandi' })
    expect(within(rail).getByText('Email Anda')).toBeTruthy()
    expect(within(rail).getByText('Kode reset')).toBeTruthy()
    expect(within(rail).getByText('Kata sandi baru')).toBeTruthy()
    expect(screen.queryByText(/stepemail|wizard\./i)).toBeNull()

    await typeCode(user, '  ab12CD34')
    await user.click(screen.getByRole('button', { name: 'Periksa kode' }))
    await screen.findByLabelText('Kata sandi baru')
    expect(screen.queryByLabelText('Email akun')).toBeNull()

    await user.type(screen.getByLabelText('Kata sandi baru'), 'abc12345')
    await user.type(screen.getByLabelText('Ulangi kata sandi baru'), 'abc12345')
    await user.click(screen.getByRole('button', { name: 'Ganti kata sandi' }))
    await screen.findByRole('heading', { name: 'Kata sandi Anda berhasil diganti.' })

    expect(forgot).toEqual({ email: 'admin@kidversa.id' })
    expect(verify).toEqual({ email: 'admin@kidversa.id', code: 'ab12CD34' })
    expect(reset).toEqual({ email: 'admin@kidversa.id', code: 'ab12CD34', new_password: 'abc12345' })
  })

  it('keeps the code form open on a server-side validation error and lets the user retry', async () => {
    let calls = 0
    server.use(
      ...happyApi().slice(0, 1),
      http.post('/api/auth/reset/verify', () => (calls += 1, calls === 1 ? fail('VALIDATION') : ok({ verified: true }))),
      http.post('/api/auth/reset', () => ok({ reset: true })),
    )
    const user = userEvent.setup()
    renderApp(<PasswordResetWizard />)

    await reachCodeStep(user)
    await typeCode(user, 'wrong123')
    await user.click(screen.getByRole('button', { name: 'Periksa kode' }))
    await screen.findByText('Data tidak valid. Periksa kembali isian Anda.')
    expect(codeBoxes()).toHaveLength(8)

    await user.click(screen.getByRole('button', { name: 'Periksa kode' }))
    await screen.findByLabelText('Kata sandi baru')
    expect(calls).toBe(2)
  })

  it('surfaces RESET_EXPIRED from the verify step', async () => {
    server.use(...happyApi().slice(0, 1), http.post('/api/auth/reset/verify', () => fail('RESET_EXPIRED')))
    const user = userEvent.setup()
    renderApp(<PasswordResetWizard />)

    await reachCodeStep(user)
    await typeCode(user, 'AB12CD34')
    await user.click(screen.getByRole('button', { name: 'Periksa kode' }))

    await screen.findByText('Kode kedaluwarsa. Minta kode baru.')
    expect(screen.queryByLabelText('Kata sandi baru')).toBeNull()
  })

  it('resends the code and keeps the email when navigating back', async () => {
    let forgotCalls = 0
    let verifyCalls = 0
    server.use(
      http.post('/api/auth/forgot', () => (forgotCalls += 1, ok({ sent: true }))),
      http.post('/api/auth/reset/verify', () => (verifyCalls += 1, ok({ verified: true }))),
      http.post('/api/auth/reset', () => ok({ reset: true })),
    )
    const user = userEvent.setup()
    renderApp(<PasswordResetWizard />)

    await reachCodeStep(user)
    await typeCode(user, 'AB12CD34')
    await user.click(screen.getByRole('button', { name: 'Kirim ulang kode' }))
    await screen.findByText(/Kode dikirim ke admin@kidversa.id/)
    expect(forgotCalls).toBe(2)
    expect(readCode()).toBe('') // a resent code starts with empty boxes

    await user.click(screen.getByRole('button', { name: 'Ubah email' }))
    expect((await screen.findByLabelText('Email akun')).getAttribute('value')).toBe('admin@kidversa.id')
    await user.click(screen.getByRole('button', { name: 'Kirim kode' }))

    await typeCode(user, 'AB12CD34')
    await user.click(screen.getByRole('button', { name: 'Periksa kode' }))
    await screen.findByLabelText('Kata sandi baru')
    await user.click(screen.getByRole('button', { name: 'Ubah kode' }))
    expect(readCode()).toBe('AB12CD34')
    expect(verifyCalls).toBe(1)
  })

  it('renders RATE_LIMITED and stays usable for a retry', async () => {
    let calls = 0
    server.use(
      http.post('/api/auth/forgot', () => {
        calls += 1
        return calls === 1
          ? HttpResponse.json(
              { error: { code: 'RATE_LIMITED', message: 'RATE_LIMITED message' } },
              { headers: { 'Retry-After': '30' } },
            )
          : ok({ sent: true })
      }),
      http.post('/api/auth/reset/verify', () => ok({ verified: true })),
    )
    const user = userEvent.setup()
    renderApp(<PasswordResetWizard />)

    await user.type(await screen.findByLabelText('Email akun'), 'admin@kidversa.id')
    await user.click(screen.getByRole('button', { name: 'Kirim kode' }))
    await screen.findByText('Terlalu banyak permintaan. Tunggu sebentar lalu coba lagi.')

    await user.click(screen.getByRole('button', { name: 'Kirim kode' }))
    await screen.findByText(/Kode dikirim ke admin@kidversa.id/)
    expect(calls).toBe(2)
  })

  it('blocks password mismatch before posting the final step', async () => {
    let resetCalls = 0
    server.use(...happyApi().slice(0, 2), http.post('/api/auth/reset', () => (resetCalls += 1, ok({ reset: true }))))
    const user = userEvent.setup()
    renderApp(<PasswordResetWizard />)

    await reachPasswordStep(user)
    await user.type(screen.getByLabelText('Kata sandi baru'), 'abc12345')
    await user.type(screen.getByLabelText('Ulangi kata sandi baru'), 'abc123456')
    await user.click(screen.getByRole('button', { name: 'Ganti kata sandi' }))

    await screen.findByText('Kata sandi tidak sama.')
    expect(resetCalls).toBe(0)
  })

  it('RESET_USED at the final step auto-logs in with the new password and lands on done', async () => {
    let loginPayload: unknown = null
    server.use(
      ...happyApi().slice(0, 2),
      http.post('/api/auth/reset', () => fail('RESET_USED')),
      http.post('/api/auth/login', async ({ request }) => {
        loginPayload = await request.json()
        return ok(makeLoginData())
      }),
    )
    const user = userEvent.setup()
    renderApp(<PasswordResetWizard />)

    await reachPasswordStep(user)
    await user.type(screen.getByLabelText('Kata sandi baru'), 'abc12345')
    await user.type(screen.getByLabelText('Ulangi kata sandi baru'), 'abc12345')
    await user.click(screen.getByRole('button', { name: 'Ganti kata sandi' }))

    await screen.findByRole('heading', { name: 'Kata sandi Anda berhasil diganti.' })
    expect(screen.queryByText('Kode sudah dipakai. Minta kode baru.')).toBeNull()
    expect(loginPayload).toEqual({ email: 'admin@kidversa.id', password: 'abc12345' })
    expect(localStorage.getItem('kv-session')).toBe('1')
    // Auto-signed-in: the single action must take them into the app, not back
    // to a sign-in form they already passed.
    const cta = await screen.findByRole('link', { name: 'Buka dasbor' })
    expect(cta).toHaveAttribute('href', '/')
    expect(screen.queryByRole('link', { name: 'Masuk' })).toBeNull()
  })

  it('shows RESET_USED when the re-login is refused', async () => {
    server.use(
      ...happyApi().slice(0, 2),
      http.post('/api/auth/reset', () => fail('RESET_USED')),
      http.post('/api/auth/login', () => fail('INVALID_CREDENTIALS')),
    )
    const user = userEvent.setup()
    renderApp(<PasswordResetWizard />)

    await reachPasswordStep(user)
    await user.type(screen.getByLabelText('Kata sandi baru'), 'abc12345')
    await user.type(screen.getByLabelText('Ulangi kata sandi baru'), 'abc12345')
    await user.click(screen.getByRole('button', { name: 'Ganti kata sandi' }))

    await screen.findByText('Kode sudah dipakai. Minta kode baru.')
  })

  it('gives the code one labelled box per character and keeps resend outside the field', async () => {
    server.use(...happyApi())
    const user = userEvent.setup()
    renderApp(<PasswordResetWizard />)

    await reachCodeStep(user)
    const group = screen.getByRole('group', { name: 'Kode reset' })
    const boxes = within(group).getAllByRole('textbox')
    expect(boxes).toHaveLength(8)
    expect(boxes[0]).toHaveAccessibleName('Karakter ke-1 dari 8')
    expect(boxes[7]).toHaveAccessibleName('Karakter ke-8 dari 8')
    expect(group).toHaveAccessibleDescription(
      'Masukkan 8 karakter kode dari email Anda, satu karakter per kotak.',
    )

    const resend = screen.getByRole('button', { name: 'Kirim ulang kode' })
    const verify = screen.getByRole('button', { name: 'Periksa kode' })
    expect(group.contains(resend)).toBe(false)
    expect(group.contains(verify)).toBe(false)
  })

  it('fills the boxes from a paste and moves with Backspace, arrows, Home and End', async () => {
    server.use(...happyApi())
    const user = userEvent.setup()
    renderApp(<PasswordResetWizard />)

    await reachCodeStep(user)
    const boxes = codeBoxes()
    await user.click(boxes[0])
    await user.paste(' AB12CD34 ')
    expect(readCode()).toBe('AB12CD34')
    expect(boxes[7]).toHaveFocus()

    await user.click(boxes[1])
    await user.keyboard('{Backspace}')
    expect(boxes[1]).toHaveValue('')
    expect(readCode()).toBe('A12CD34')

    await user.keyboard('{Backspace}')
    expect(readCode()).toBe('12CD34')
    expect(boxes[0]).toHaveFocus()

    await user.keyboard('{End}')
    expect(boxes[7]).toHaveFocus()
    await user.keyboard('{Home}')
    expect(boxes[0]).toHaveFocus()
    await user.keyboard('{ArrowRight}')
    expect(boxes[1]).toHaveFocus()
  })

  it('blocks an incomplete code before the verify call', async () => {
    let verifyCalls = 0
    server.use(
      ...happyApi().slice(0, 1),
      http.post('/api/auth/reset/verify', () => (verifyCalls += 1, ok({ verified: true }))),
    )
    const user = userEvent.setup()
    renderApp(<PasswordResetWizard />)

    await reachCodeStep(user)
    await typeCode(user, 'AB12')
    await user.click(screen.getByRole('button', { name: 'Periksa kode' }))

    await screen.findByText('Masukkan seluruh 8 karakter kode.')
    expect(verifyCalls).toBe(0)
  })

  it('marks every box invalid and describes the error when the server rejects the code', async () => {
    server.use(...happyApi().slice(0, 1), http.post('/api/auth/reset/verify', () => fail('VALIDATION')))
    const user = userEvent.setup()
    renderApp(<PasswordResetWizard />)

    await reachCodeStep(user)
    await typeCode(user, 'wrong123')
    await user.click(screen.getByRole('button', { name: 'Periksa kode' }))

    await screen.findByText('Data tidak valid. Periksa kembali isian Anda.')
    expect(codeBoxes().every((box) => box.getAttribute('aria-invalid') === 'true')).toBe(true)
    expect(screen.getByRole('group', { name: 'Kode reset' }).getAttribute('aria-describedby')).toContain(
      'kv-wizard-error',
    )
  })

  it('shows one sign-in action and current copy on the completion screen', async () => {
    server.use(...happyApi())
    const user = userEvent.setup()
    renderApp(<PasswordResetWizard />)

    await reachPasswordStep(user)
    await user.type(screen.getByLabelText('Kata sandi baru'), 'abc12345')
    await user.type(screen.getByLabelText('Ulangi kata sandi baru'), 'abc12345')
    await user.click(screen.getByRole('button', { name: 'Ganti kata sandi' }))

    const lead = await screen.findByRole('heading', { name: 'Kata sandi Anda berhasil diganti.' })
    expect(lead).toHaveFocus()

    // Exactly one way forward: the primary CTA. The old footer link is gone.
    const signIn = screen.getAllByRole('link', { name: 'Masuk' })
    expect(signIn).toHaveLength(1)
    expect(signIn[0]).toHaveAttribute('href', '/login')

    // No instruction from an earlier step survives into the completion state.
    expect(screen.queryByText(/Kode dikirim ke/)).toBeNull()
    expect(screen.queryByText(/Kami kirim kode ke email Anda/)).toBeNull()
    expect(screen.queryByText('Atur ulang kata sandi')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Ganti kata sandi' })).toBeNull()
  })

  it('keeps the header copy in step with the current step', async () => {
    server.use(...happyApi())
    const user = userEvent.setup()
    renderApp(<PasswordResetWizard />)

    expect(screen.getByText(/Kami kirim kode ke email Anda/)).toBeTruthy()

    await reachCodeStep(user)
    expect(screen.getByText('Masukkan kode yang kami kirim ke email Anda.')).toBeTruthy()
    expect(screen.queryByText(/Kami kirim kode ke email Anda/)).toBeNull()

    await typeCode(user, 'AB12CD34')
    await user.click(screen.getByRole('button', { name: 'Periksa kode' }))
    await screen.findByLabelText('Kata sandi baru')
    expect(screen.getByText('Pilih kata sandi baru untuk akun Anda.')).toBeTruthy()

    await user.type(screen.getByLabelText('Kata sandi baru'), 'abc12345')
    await user.type(screen.getByLabelText('Ulangi kata sandi baru'), 'abc12345')
    await user.click(screen.getByRole('button', { name: 'Ganti kata sandi' }))
    await screen.findByRole('heading', { name: 'Kata sandi Anda berhasil diganti.' })
    expect(screen.getByText('Masuk dengan kata sandi baru Anda untuk melanjutkan.')).toBeTruthy()
  })
})

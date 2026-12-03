/**
 * Profile redesign: read-first identity (inputs only after Edit), a labeled
 * active-email detail, password change hidden behind a Danger Zone button,
 * and password-protected self-deactivate/self-delete (absent for SA).
 */
import { describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import { http } from 'msw'
import ProfilePage from './ProfilePage'
import { renderApp } from '../../test/render'
import { server } from '../../test/setup'
import { fail, makeLoginData, makeUser, ok } from '../../test/handlers'
import { avatarUrl } from '../../lib/avatar'

vi.mock('../../components/profile/PhotoEditorModal', () => ({
  default: function FakeEditor(props: {
    open: boolean
    uploading: boolean
    progress: number
    onClose: () => void
    onConfirm: (file: File) => void
    onDelete: () => void
  }) {
    if (!props.open) return null
    return (
      <div data-testid="fake-editor">
        <button onClick={() => props.onConfirm(new File(['x'], 'avatar.jpg', { type: 'image/jpeg' }))}>
          FAKE-CONFIRM
        </button>
        <button onClick={() => props.onDelete()}>FAKE-DELETE</button>
        <button onClick={() => props.onClose()}>FAKE-CLOSE</button>
        <span data-testid="fake-editor-upload">{props.uploading ? 'up' : 'idle'}</span>
        <span data-testid="fake-editor-progress">{props.progress}</span>
      </div>
    )
  },
}))

function section(title: string): HTMLElement {
  const heading = screen.getByRole('heading', { name: title })
  const found = heading.closest('section')
  if (!found) throw new Error(`section for ${title} not found`)
  return found as HTMLElement
}

const identity = () => section('Identitas')
const details = () => section('Detail akun')
const danger = () => section('Zona berbahaya')

async function renderProfile(identityLine = 'admin@kidversa.id · Admin · Bandung'): Promise<void> {
  renderApp(<ProfilePage />, { session: makeLoginData() })
  await screen.findByText(identityLine)
}

async function openEdit(user: UserEvent): Promise<HTMLElement> {
  await user.click(within(identity()).getByRole('button', { name: 'Ubah' }))
  return identity()
}

describe('profile is read-first', () => {
  it('shows the identity summary, a labeled active email, and no editable inputs', async () => {
    await renderProfile()

    expect(within(identity()).getByText('Admin Bandung')).toBeInTheDocument()
    expect(within(details()).getByText('admin@kidversa.id')).toBeInTheDocument()
    expect(within(details()).getByText('Email')).toBeInTheDocument()
    expect(within(details()).getByText('+62811111111')).toBeInTheDocument()
    expect(within(details()).getByText('#1')).toBeInTheDocument()
    expect(screen.queryByLabelText('Nama')).toBeNull()
    expect(screen.queryByLabelText('Email')).toBeNull()
    expect(screen.queryByLabelText('Kata sandi baru')).toBeNull()
  })

  it('navigates between sections with a keyboard-focusable index', async () => {
    const user = userEvent.setup()
    await renderProfile()

    const nav = screen.getByRole('navigation', { name: 'Navigasi bagian profil' })
    const links = within(nav).getAllByRole('button')
    expect(links).toHaveLength(3)
    expect(links[0]).toHaveAttribute('aria-current', 'true')

    await user.click(within(nav).getByRole('button', { name: 'Detail akun' }))
    expect(within(nav).getByRole('button', { name: 'Detail akun' })).toHaveAttribute(
      'aria-current',
      'true',
    )
    expect(screen.getByRole('heading', { name: 'Detail akun' })).toHaveFocus()
  })

  it('reveals the form only on Edit and hides it again on Cancel without saving', async () => {
    let patches = 0
    server.use(
      http.patch('/api/auth/profile', () => {
        patches += 1
        return ok({ user: makeUser() })
      }),
    )
    const user = userEvent.setup()
    await renderProfile()

    const area = await openEdit(user)
    await user.clear(within(area).getByLabelText('Nama'))
    await user.type(within(area).getByLabelText('Nama'), 'Diubah')
    await user.click(within(area).getAllByRole('button', { name: 'Batal' })[0])

    expect(screen.queryByLabelText('Nama')).toBeNull()
    expect(patches).toBe(0)
  })
})

describe('profile identity edit', () => {
  it('trims the name, sends the active email, updates the view and toasts', async () => {
    let payload: unknown = null
    server.use(
      http.patch('/api/auth/profile', async ({ request }) => {
        payload = await request.json()
        return ok({ user: makeUser({ name: 'Rina Aditya' }) })
      }),
    )
    const user = userEvent.setup()
    await renderProfile()

    const area = await openEdit(user)
    await user.clear(within(area).getByLabelText('Nama'))
    await user.type(within(area).getByLabelText('Nama'), '  Rina Aditya  ')
    await user.click(within(area).getByRole('button', { name: 'Simpan' }))

    await waitFor(() => expect(payload).toEqual({ name: 'Rina Aditya', email: 'admin@kidversa.id' }))
    expect(await screen.findByText('Rina Aditya')).toBeInTheDocument()
    expect(screen.queryByLabelText('Nama')).toBeNull()
    await waitFor(() =>
      expect(document.querySelector('.ant-message')?.textContent).toContain(
        'Detail profil berhasil disimpan.',
      ),
    )
  })

  it('requires the current password before an email change is submitted', async () => {
    let patches = 0
    server.use(
      http.patch('/api/auth/profile', () => {
        patches += 1
        return ok({ user: makeUser({ email: 'rina@kidversa.id' }) })
      }),
    )
    const user = userEvent.setup()
    await renderProfile()

    const area = await openEdit(user)
    await user.clear(within(area).getByLabelText('Email'))
    await user.type(within(area).getByLabelText('Email'), 'rina@kidversa.id')
    await user.click(within(area).getByRole('button', { name: 'Simpan' }))

    const field = within(area).getByLabelText('Kata sandi saat ini').closest('.ant-form-item')
    await waitFor(() =>
      expect(field?.querySelector('.ant-form-item-explain-error')).toHaveTextContent('Wajib diisi.'),
    )
    expect(patches).toBe(0)

    await user.type(within(area).getByLabelText('Kata sandi saat ini'), 'rahasia1')
    await user.click(within(area).getByRole('button', { name: 'Simpan' }))
    await waitFor(() => expect(patches).toBe(1))
    expect(await screen.findByText('rina@kidversa.id')).toBeInTheDocument()
  })

  it('maps EMAIL_TAKEN to the email field without a generic alert', async () => {
    server.use(http.patch('/api/auth/profile', () => fail('EMAIL_TAKEN')))
    const user = userEvent.setup()
    await renderProfile()

    const area = await openEdit(user)
    await user.clear(within(area).getByLabelText('Email'))
    await user.type(within(area).getByLabelText('Email'), 'rina@kidversa.id')
    await user.type(within(area).getByLabelText('Kata sandi saat ini'), 'rahasia1')
    await user.click(within(area).getByRole('button', { name: 'Simpan' }))

    const field = within(area).getByLabelText('Email').closest('.ant-form-item')
    await waitFor(() =>
      expect(field?.querySelector('.ant-form-item-explain-error')).toHaveTextContent(
        'Email sudah digunakan.',
      ),
    )
    expect(within(area).queryByRole('alert')).toBeNull()
  })

  it('shows a section alert for other failures', async () => {
    server.use(http.patch('/api/auth/profile', () => fail('INTERNAL')))
    const user = userEvent.setup()
    await renderProfile()

    const area = await openEdit(user)
    await user.click(within(area).getByRole('button', { name: 'Simpan' }))

    expect(
      await within(area).findByText('Terjadi kesalahan tak terduga. Coba lagi.'),
    ).toBeInTheDocument()
  })
})

describe('password changes only on demand', () => {
  async function openPasswordModal(user: UserEvent): Promise<HTMLElement> {
    await user.click(within(danger()).getByRole('button', { name: 'Ubah kata sandi' }))
    return screen.getByRole('dialog')
  }

  it('keeps the password fields hidden until the Danger Zone button is pressed', async () => {
    const user = userEvent.setup()
    await renderProfile()
    expect(screen.queryByLabelText('Kata sandi baru')).toBeNull()

    const dialog = await openPasswordModal(user)
    expect(within(dialog).getByLabelText('Kata sandi saat ini')).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Kata sandi baru')).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Ulangi kata sandi baru')).toBeInTheDocument()
  })

  it('blocks a mismatched confirmation without POSTing', async () => {
    let posts = 0
    server.use(
      http.post('/api/auth/change-password', () => {
        posts += 1
        return ok({})
      }),
    )
    const user = userEvent.setup()
    await renderProfile()
    const dialog = await openPasswordModal(user)

    await user.type(within(dialog).getByLabelText('Kata sandi saat ini'), 'rahasia1')
    await user.type(within(dialog).getByLabelText('Kata sandi baru'), 'rahasia12')
    await user.type(within(dialog).getByLabelText('Ulangi kata sandi baru'), 'rahasia13')
    await user.click(within(dialog).getByRole('button', { name: 'Simpan' }))

    const field = within(dialog).getByLabelText('Ulangi kata sandi baru').closest('.ant-form-item')
    await waitFor(() =>
      expect(field?.querySelector('.ant-form-item-explain-error')).toHaveTextContent(
        'Kata sandi tidak sama.',
      ),
    )
    expect(posts).toBe(0)
  })

  it('posts exactly the two credentials, toasts and closes the modal', async () => {
    let payload: unknown = null
    server.use(
      http.post('/api/auth/change-password', async ({ request }) => {
        payload = await request.json()
        return ok({})
      }),
    )
    const user = userEvent.setup()
    await renderProfile()
    const dialog = await openPasswordModal(user)

    await user.type(within(dialog).getByLabelText('Kata sandi saat ini'), 'rahasia1')
    await user.type(within(dialog).getByLabelText('Kata sandi baru'), 'rahasia12')
    await user.type(within(dialog).getByLabelText('Ulangi kata sandi baru'), 'rahasia12')
    await user.click(within(dialog).getByRole('button', { name: 'Simpan' }))

    await waitFor(() =>
      expect(payload).toEqual({ current_password: 'rahasia1', new_password: 'rahasia12' }),
    )
    await waitFor(() =>
      expect(document.querySelector('.ant-message')?.textContent).toContain(
        'Kata sandi berhasil diganti. Perangkat lain perlu masuk kembali.',
      ),
    )
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('maps INVALID_CREDENTIALS to the current-password field', async () => {
    server.use(http.post('/api/auth/change-password', () => fail('INVALID_CREDENTIALS')))
    const user = userEvent.setup()
    await renderProfile()
    const dialog = await openPasswordModal(user)

    await user.type(within(dialog).getByLabelText('Kata sandi saat ini'), 'rahasia1')
    await user.type(within(dialog).getByLabelText('Kata sandi baru'), 'rahasia12')
    await user.type(within(dialog).getByLabelText('Ulangi kata sandi baru'), 'rahasia12')
    await user.click(within(dialog).getByRole('button', { name: 'Simpan' }))

    const field = within(dialog).getByLabelText('Kata sandi saat ini').closest('.ant-form-item')
    await waitFor(() =>
      expect(field?.querySelector('.ant-form-item-explain-error')).toHaveTextContent(
        'Email atau kata sandi salah.',
      ),
    )
  })
})

describe('danger zone', () => {
  async function fillDangerPassword(user: UserEvent, dialog: HTMLElement, password = 'rahasia1') {
    await user.type(within(dialog).getByLabelText('Kata sandi saat ini'), password)
  }

  it('hides self-deactivate and self-delete from a Superadmin', async () => {
    renderApp(<ProfilePage />, {
      session: makeLoginData({
        user: makeUser({ role: 'SA', school_id: null }),
        school: null,
      }),
    })
    expect(await screen.findByText('admin@kidversa.id · Superadmin')).toBeInTheDocument()

    expect(within(danger()).getByRole('button', { name: 'Ubah kata sandi' })).toBeInTheDocument()
    expect(within(danger()).queryByRole('button', { name: 'Nonaktifkan akun' })).toBeNull()
    expect(within(danger()).queryByRole('button', { name: 'Hapus akun' })).toBeNull()
  })

  it('requires the typed phrase and password before deactivating', async () => {
    let payload: unknown = null
    let posts = 0
    server.use(
      http.post('/api/auth/deactivate', async ({ request }) => {
        payload = await request.json()
        posts += 1
        return ok({ deactivated: true })
      }),
      http.post('/api/auth/logout', () => ok({})),
    )
    const user = userEvent.setup()
    await renderProfile()

    await user.click(within(danger()).getByRole('button', { name: 'Nonaktifkan akun' }))
    const dialog = screen.getByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Nonaktifkan akun' }))
    expect(posts).toBe(0) // typed confirm still missing

    await user.type(within(dialog).getByPlaceholderText('NONAKTIFKAN'), 'NONAKTIFKAN')
    await user.click(within(dialog).getByRole('button', { name: 'Nonaktifkan akun' }))
    expect(posts).toBe(0) // password still missing
    const passwordField = within(dialog).getByLabelText('Kata sandi saat ini').closest('.ant-form-item')
    await waitFor(() => expect(passwordField).toHaveTextContent('Wajib diisi.'))

    await fillDangerPassword(user, dialog)
    await user.click(within(dialog).getByRole('button', { name: 'Nonaktifkan akun' }))

    await waitFor(() => expect(payload).toEqual({ current_password: 'rahasia1' }))
    await waitFor(() =>
      expect(document.querySelector('.ant-message')?.textContent).toContain(
        'Akun dinonaktifkan. Anda telah keluar.',
      ),
    )
  })

  it('keeps the delete dialog open and lists open groups on HAS_OPEN_GROUPS', async () => {
    server.use(
      http.post('/api/auth/delete-account', () =>
        fail('HAS_OPEN_GROUPS', {
          groups: [{ gid: 5, session_id: 9, session_name: 'Kelas Seni' }],
        }),
      ),
    )
    const user = userEvent.setup()
    await renderProfile()

    await user.click(within(danger()).getByRole('button', { name: 'Hapus akun' }))
    const dialog = screen.getByRole('dialog')
    await user.type(within(dialog).getByPlaceholderText('Admin Bandung'), 'Admin Bandung')
    await fillDangerPassword(user, dialog)
    await user.click(within(dialog).getByRole('button', { name: 'Hapus akun' }))

    expect(await within(dialog).findByText('Kelas Seni')).toBeInTheDocument()
    expect(
      within(dialog).getByText('User masih memimpin kelompok aktif. Alihkan kelompok dulu.'),
    ).toBeInTheDocument()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('deletes the account after typed name + password, then signs out', async () => {
    let payload: unknown = null
    server.use(
      http.post('/api/auth/delete-account', async ({ request }) => {
        payload = await request.json()
        return ok({ deleted: true })
      }),
      http.post('/api/auth/logout', () => ok({})),
    )
    const user = userEvent.setup()
    await renderProfile()

    await user.click(within(danger()).getByRole('button', { name: 'Hapus akun' }))
    const dialog = screen.getByRole('dialog')
    await user.type(within(dialog).getByPlaceholderText('Admin Bandung'), 'Admin Bandung')
    await fillDangerPassword(user, dialog)
    await user.click(within(dialog).getByRole('button', { name: 'Hapus akun' }))

    await waitFor(() => expect(payload).toEqual({ current_password: 'rahasia1' }))
    await waitFor(() =>
      expect(document.querySelector('.ant-message')?.textContent).toContain(
        'Akun dihapus. Anda telah keluar.',
      ),
    )
    expect(localStorage.getItem('kv-session')).toBeNull()
  })
})

describe('profile photo', () => {
  const editor = () => screen.getByTestId('fake-editor')

  it('shows the fallback avatar and opens the editor', async () => {
    const user = userEvent.setup()
    await renderProfile()

    expect(identity().querySelector('.kv-profile-photo img')).toHaveAttribute(
      'src',
      avatarUrl('Admin Bandung'),
    )
    await user.click(within(identity()).getByRole('button', { name: 'Ubah foto' }))
    expect(editor()).toBeInTheDocument()
    await user.click(within(editor()).getByText('FAKE-CLOSE'))
    expect(screen.queryByTestId('fake-editor')).toBeNull()
  })

  it('uploads the composed file, updates the avatar and toasts', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    let seenIdem = ''
    server.use(
      http.post('/api/auth/profile-photo', async ({ request }) => {
        seenIdem = request.headers.get('x-idempotency-key') ?? ''
        await gate
        return ok({ user: makeUser({ photo_url: '/uploads/avatars/1/abc.png' }) })
      }),
    )
    const user = userEvent.setup()
    await renderProfile()

    await user.click(within(identity()).getByRole('button', { name: 'Ubah foto' }))
    await user.click(within(editor()).getByText('FAKE-CONFIRM'))
    await waitFor(() =>
      expect(editor().querySelector('[data-testid="fake-editor-upload"]')).toHaveTextContent('up'),
    )
    expect(seenIdem).not.toBe('')

    release()
    await waitFor(() =>
      expect(document.querySelector('.ant-message')?.textContent).toContain(
        'Foto profil diperbarui.',
      ),
    )
    expect(screen.queryByTestId('fake-editor')).toBeNull()
    expect(identity().querySelector('.kv-profile-photo img')).toHaveAttribute(
      'src',
      '/uploads/avatars/1/abc.png',
    )
  })

  it('deletes the photo via DELETE and reverts to the fallback avatar', async () => {
    let deletes = 0
    server.use(
      http.delete('/api/auth/profile-photo', () => {
        deletes += 1
        return ok({ user: makeUser() })
      }),
    )
    const user = userEvent.setup()
    await renderProfile()

    await user.click(within(identity()).getByRole('button', { name: 'Ubah foto' }))
    await user.click(within(editor()).getByText('FAKE-DELETE'))

    await waitFor(() =>
      expect(document.querySelector('.ant-message')?.textContent).toContain(
        'Foto profil dihapus.',
      ),
    )
    expect(deletes).toBe(1)
    expect(identity().querySelector('.kv-profile-photo img')).toHaveAttribute(
      'src',
      avatarUrl('Admin Bandung'),
    )
  })

  it('keeps the editor open on an upload failure and shows an alert', async () => {
    server.use(http.post('/api/auth/profile-photo', () => fail('VALIDATION')))
    const user = userEvent.setup()
    await renderProfile()

    await user.click(within(identity()).getByRole('button', { name: 'Ubah foto' }))
    await user.click(within(editor()).getByText('FAKE-CONFIRM'))

    expect(
      await within(identity()).findByText('Data tidak valid. Periksa kembali isian Anda.'),
    ).toBeInTheDocument()
    expect(editor()).toBeInTheDocument()
  })
})

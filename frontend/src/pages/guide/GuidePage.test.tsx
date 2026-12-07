import { fireEvent, screen, within } from '@testing-library/react'
import { act } from 'react'
import { describe, expect, it } from 'vitest'
import i18n from '../../lib/i18n'
import { renderApp } from '../../test/render'
import GuidePage from './GuidePage'
import { GUIDES } from './content'

function currentStep() {
  return document.querySelector('.kv-guide__step.is-current')
}

describe('guide dashboard', () => {
  it('renders the role guide with its screenshot and numbered instructions', () => {
    renderApp(<GuidePage role="FASILITATOR" />)

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Panduan fasilitator')
    expect(screen.getByRole('heading', { level: 2, name: 'Masuk ke akun Anda' })).toBeInTheDocument()
    expect(screen.getByText('Langkah 1 dari 7')).toBeInTheDocument()
    expect(
      screen.getByRole('img', { name: 'Halaman masuk dengan kolom email dan kata sandi.' }),
    ).toHaveAttribute('src', '/guide/login.png')

    const bullets = document.querySelector('.kv-guide__bullets')
    expect(bullets).not.toBeNull()
    expect(within(bullets as HTMLElement).getAllByRole('listitem')).toHaveLength(3)
  })

  it.each([
    ['ADMIN', 'Panduan admin', 7],
    ['SA', 'Panduan superadmin', 7],
  ] as const)('renders the %s guide', (role, title, total) => {
    renderApp(<GuidePage role={role} />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(title)
    expect(screen.getByText(`Langkah 1 dari ${total}`)).toBeInTheDocument()
  })

  it('moves between steps by click and by keyboard', () => {
    renderApp(<GuidePage role="FASILITATOR" />)
    const buttons = screen.getAllByRole('button', { name: /Temukan sesi tugas Anda/ })
    const target = buttons[0]

    fireEvent.click(target)
    expect(screen.getByRole('heading', { level: 2, name: 'Temukan sesi tugas Anda' })).toBeInTheDocument()
    expect(currentStep()).toHaveTextContent('Temukan sesi tugas Anda')

    fireEvent.keyDown(target, { key: 'ArrowDown' })
    expect(screen.getByRole('heading', { level: 2, name: 'Buka kelompok dan peserta' })).toBeInTheDocument()

    fireEvent.keyDown(target, { key: 'End' })
    expect(screen.getByRole('heading', { level: 2, name: 'Admin menutup sesi' })).toBeInTheDocument()
  })

  it('uses English copy when the language changes', async () => {
    renderApp(<GuidePage role="ADMIN" />)
    await act(async () => {
      await i18n.changeLanguage('en')
    })
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Admin guide')
    expect(screen.getByText('Step 1 of 7')).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { level: 2, name: 'Create a new session' }),
    ).toBeInTheDocument()
  })

  it('keeps every step in content.ts backed by translated copy', () => {
    for (const guide of Object.values(GUIDES)) {
      const steps = guide.sections.flatMap((section) => section.steps)
      expect(steps.length).toBeGreaterThan(0)
      for (const step of steps) {
        for (const lang of ['id', 'en'] as const) {
          const resource = i18n.getResourceBundle(lang, 'guide') as Record<string, unknown>
          const node = (resource[guide.key] as Record<string, unknown>).steps as Record<
            string,
            Record<string, unknown>
          >
          expect(node[step.id]?.title, `${lang}/${guide.key}/${step.id}`).toBeTruthy()
          expect(node[step.id]?.bullets, `${lang}/${guide.key}/${step.id}/bullets`).toBeTruthy()
        }
      }
    }
  })
})

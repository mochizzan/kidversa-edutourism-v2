import { fireEvent, screen, waitFor } from '@testing-library/react'
import { useLocation } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { makeLoginData, makeUser } from '../test/handlers'
import { renderApp } from '../test/render'
import { useAuth, type Role } from '../lib/auth'
import SettingsModal from './SettingsModal'

function PathProbe() {
  const { pathname } = useLocation()
  return <output data-testid="path">{pathname}</output>
}

function AuthProbe() {
  const { user } = useAuth()
  return <output data-testid="role">{user?.role ?? 'none'}</output>
}

describe('settings guide link', () => {
  it.each([
    ['FASILITATOR', '/guide/facilitator'],
    ['ADMIN', '/guide/admin'],
    ['SA', '/guide/super-admin'],
  ] as const)('sends a %s user to their guide', async (role, path) => {
    const onClose = vi.fn()
    renderApp(null, {
      route: '/',
      session: makeLoginData({ user: makeUser({ role: role as Role }) }),
      routes: [
        {
          path: '/',
          element: (
            <>
              <SettingsModal open onClose={onClose} />
              <AuthProbe />
              <PathProbe />
            </>
          ),
        },
        { path: path, element: <PathProbe /> },
      ],
    })

    await waitFor(() => expect(screen.getByTestId('role')).toHaveTextContent(role))
    fireEvent.click(screen.getByRole('button', { name: 'Buka panduan' }))
    expect(screen.getByTestId('path')).toHaveTextContent(path)
    expect(onClose).toHaveBeenCalledOnce()
  })
})

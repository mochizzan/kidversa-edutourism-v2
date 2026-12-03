/**
 * `/reports` index: the shared session picker routes each row into the
 * per-session reports matrix.
 */
import { describe, expect, it } from 'vitest'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { Outlet, useLocation, type RouteObject } from 'react-router'
import ReportsIndexPage from './ReportsIndexPage'
import { renderApp } from '../../test/render'
import { server } from '../../test/setup'
import { sessionRow } from '../../test/helpers.cov-session'

function LocationProbe() {
  const location = useLocation()
  return <div data-testid="location">{location.pathname}</div>
}

describe('reports index page', () => {
  it('lists sessions with a row action into their reports matrix', async () => {
    server.use(
      http.get('/api/sessions', () =>
        HttpResponse.json({
          data: [sessionRow(1, 'Kelas Batik Senin'), sessionRow(2, 'Kelas Batik Selasa')],
          meta: { page: 1, per_page: 20, total: 2 },
        }),
      ),
    )
    renderApp(<ReportsIndexPage />, { route: '/reports' })

    expect(await screen.findByText('Kelas Batik Senin')).toBeInTheDocument()
    expect(screen.getByText('Kelas Batik Selasa')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Lihat' })).toHaveLength(2)
    screen.getByText('Rapor sesi')
    screen.getByText('Pilih sesi')
  })

  it('opens the selected session’s reports under the /reports route', async () => {
    server.use(
      http.get('/api/sessions', () =>
        HttpResponse.json({
          data: [sessionRow(1, 'Kelas Batik Senin')],
          meta: { page: 1, per_page: 20, total: 1 },
        }),
      ),
    )
    const user = userEvent.setup()
    const routes: RouteObject[] = [
      {
        // Layout route: the probe stays mounted while child routes change.
        element: (
          <>
            <LocationProbe />
            <Outlet />
          </>
        ),
        children: [
          { path: '/reports', element: <ReportsIndexPage /> },
          { path: '/reports/:sid/topics', element: <div>Pemilih topik</div> },
        ],
      },
    ]
    renderApp(null, { routes, route: '/reports' })

    expect(await screen.findByText('Kelas Batik Senin')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Lihat' }))
    expect(screen.getByTestId('location')).toHaveTextContent('/reports/1/topics')
    expect(await screen.findByText('Pemilih topik')).toBeInTheDocument()
  })
})

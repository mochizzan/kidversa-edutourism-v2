/** Report routes (REQ9): `/reports` is the session picker; selecting a row opens
 * `/reports/:sid/topics` (topic picker) → `/reports/:sid/topics/:stid`
 * (participant table + batch submit) → `/reports/:sid/topics/:stid/children/:cid`
 * (focused single-child report edit). The whole flow stays under the `/reports`
 * route family — reports are session-scoped data, not a nested `/sessions` URL.
 * All roles (server scopes FAS to own/reduced groups, 02§2b). */
import type { RouteObject } from 'react-router'
import { Navigate, useParams } from 'react-router'
import { RequireRole } from '../../router'
import ReportsIndexPage from '../reports/ReportsIndexPage'
import ReportsPage from '../reports/ReportsPage'
import ReportsParticipantsPage from '../reports/ReportsParticipantsPage'
import ReportsTopicsPage from '../reports/ReportsTopicsPage'

/** Old entry point: reports are entered through the topic picker now. */
function ReportsRedirect() {
  const { sid } = useParams()
  return <Navigate to={`/reports/${sid}/topics`} replace />
}

export const reportsRoutes: RouteObject[] = [
  {
    path: '/reports',
    element: (
      <RequireRole>
        <ReportsIndexPage />
      </RequireRole>
    ),
  },
  {
    path: '/reports/:sid',
    element: (
      <RequireRole>
        <ReportsRedirect />
      </RequireRole>
    ),
  },
  {
    path: '/reports/:sid/topics',
    element: (
      <RequireRole>
        <ReportsTopicsPage />
      </RequireRole>
    ),
  },
  {
    path: '/reports/:sid/topics/:stid',
    element: (
      <RequireRole>
        <ReportsParticipantsPage />
      </RequireRole>
    ),
  },
  {
    path: '/reports/:sid/topics/:stid/children/:cid',
    element: (
      <RequireRole>
        <ReportsPage />
      </RequireRole>
    ),
  },
]

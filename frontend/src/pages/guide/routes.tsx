import type { RouteObject } from 'react-router'
import { RequireRole } from '../../router'
import type { Role } from '../../lib/auth'
import GuidePage, { GuideIndexRedirect } from './GuidePage'

function rolePage(role: Role, roles: readonly Role[]) {
  return (
    <RequireRole roles={roles}>
      <GuidePage key={role} role={role} />
    </RequireRole>
  )
}

export const guideRoutes: RouteObject[] = [
  { path: '/guide', element: <GuideIndexRedirect /> },
  {
    path: '/guide/facilitator',
    element: rolePage('FASILITATOR', ['FASILITATOR']),
  },
  { path: '/guide/admin', element: rolePage('ADMIN', ['ADMIN']) },
  { path: '/guide/super-admin', element: rolePage('SA', ['SA']) },
]

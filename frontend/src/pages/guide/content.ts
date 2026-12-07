import type { Role } from '../../lib/auth'
import { GUIDE_PATHS } from './shared'

export type GuideKey = 'facilitator' | 'admin' | 'superAdmin'

export interface GuideStepDef {
  id: string
  /** File under frontend/public/guide; shown above the instructions. */
  shot?: string
  /** Optional internal route the step is about. */
  href?: string
}

export interface GuideSectionDef {
  id: string
  steps: GuideStepDef[]
}

export interface GuideDef {
  key: GuideKey
  role: Role
  path: string
  sections: GuideSectionDef[]
}

/**
 * The guide is data, not hard-coded JSX: every visible string lives in the
 * `guide` locale namespace (id + en) under the same keys. Only ordering,
 * screenshot assets and optional deep links live here.
 */
export const GUIDES: Record<GuideKey, GuideDef> = {
  facilitator: {
    key: 'facilitator',
    role: 'FASILITATOR',
    path: GUIDE_PATHS.FASILITATOR,
    sections: [
      {
        id: 'start',
        steps: [
          { id: 'login', shot: '/guide/login.png', href: '/login' },
          { id: 'findSession', shot: '/guide/facilitator-sessions.png', href: '/sessions' },
        ],
      },
      {
        id: 'evaluate',
        steps: [
          { id: 'openGroup', shot: '/guide/facilitator-session.png' },
          { id: 'rate', shot: '/guide/assessment.png' },
          { id: 'note', shot: '/guide/assessment-note.png' },
        ],
      },
      {
        id: 'after',
        steps: [
          { id: 'gallery', shot: '/guide/gallery.png' },
          { id: 'closing', shot: '/guide/close-session.png' },
        ],
      },
    ],
  },
  admin: {
    key: 'admin',
    role: 'ADMIN',
    path: GUIDE_PATHS.ADMIN,
    sections: [
      {
        id: 'setup',
        steps: [
          { id: 'create', shot: '/guide/create-session.png', href: '/sessions' },
          { id: 'groups', shot: '/guide/session-groups.png' },
        ],
      },
      {
        id: 'run',
        steps: [
          { id: 'open', shot: '/guide/open-session.png' },
          { id: 'monitor', shot: '/guide/consent.png', href: '/consent' },
        ],
      },
      {
        id: 'finish',
        steps: [
          { id: 'reports', shot: '/guide/reports.png', href: '/reports' },
          { id: 'close', shot: '/guide/close-session.png' },
          { id: 'users', shot: '/guide/users.png', href: '/users' },
        ],
      },
    ],
  },
  superAdmin: {
    key: 'superAdmin',
    role: 'SA',
    path: GUIDE_PATHS.SA,
    sections: [
      {
        id: 'foundation',
        steps: [
          { id: 'schools', shot: '/guide/schools.png', href: '/schools' },
          { id: 'switch', shot: '/guide/school-switcher.png' },
          { id: 'users', shot: '/guide/sa-users.png', href: '/users' },
        ],
      },
      {
        id: 'connect',
        steps: [{ id: 'wa', shot: '/guide/wa-connect.png' }],
      },
      {
        id: 'run',
        steps: [
          { id: 'session', shot: '/guide/sa-session.png', href: '/sessions' },
          { id: 'reports', shot: '/guide/reports.png', href: '/reports' },
        ],
      },
      {
        id: 'finish',
        steps: [{ id: 'close', shot: '/guide/close-session.png' }],
      },
    ],
  },
}

export function guideForRole(role: Role): GuideDef {
  const found = Object.values(GUIDES).find((guide) => guide.role === role)
  return found ?? GUIDES.facilitator
}

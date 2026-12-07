import type { Role } from '../../lib/auth'

/** The three role-specific guide destinations (one page per role). */
export const GUIDE_PATHS: Record<Role, string> = {
  FASILITATOR: '/guide/facilitator',
  ADMIN: '/guide/admin',
  SA: '/guide/super-admin',
}

/** Where the settings link and the /guide redirect send a given user. */
export function guidePathForRole(role: Role | undefined): string {
  return role ? GUIDE_PATHS[role] : GUIDE_PATHS.FASILITATOR
}

import { Navigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useAuth, type Role } from '../../lib/auth'
import { guidePathForRole } from './shared'

export function GuideIndexRedirect() {
  const { user } = useAuth()
  return <Navigate to={guidePathForRole(user?.role)} replace />
}

export interface GuidePageProps {
  role: Role
}

export default function GuidePage({ role }: GuidePageProps) {
  const { t } = useTranslation('guide')
  return (
    <main className="kv-guide">
      <h1>{t('title')}</h1>
      <p>{t(`roles.${role}.title`)}</p>
    </main>
  )
}

/**
 * Profile — a read-first account dossier (F-14 + spec 09).
 *
 * Identity is displayed, never editable by default: pressing "Edit profile"
 * reveals the name/email form (changing email also asks for the current
 * password). Password change and the two irreversible account actions live in
 * the Danger Zone and only reveal their inputs after an explicit action.
 * Superadmins never see the self-deactivate/self-delete controls — the backend
 * rejects those calls too.
 */
import { useState } from 'react'
import {
  Alert,
  App as AntApp,
  Avatar,
  Button,
  Form,
  Input,
  Modal,
} from 'antd'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { api, ApiError, errorCode } from '../../lib/api'
import { useAuth, type User } from '../../lib/auth'
import { avatarUrl } from '../../lib/avatar'
import PageHeader from '../../components/PageHeader'
import ConfirmDialog from '../../components/ConfirmDialog'
import PhotoEditorModal from '../../components/profile/PhotoEditorModal'
import { toRule } from '../../lib/validation'
import { checkEmail, checkName, checkPassword } from '../auth/validation'
import './profile.css'

interface ProfileForm {
  name: string
  email: string
  current_password?: string
}

interface PasswordForm {
  current_password: string
  new_password: string
  confirm: string
}

interface PasswordOnlyForm {
  current_password: string
}

interface OpenGroup {
  gid: number
  session_id: number
  session_name: string
}

type SectionKey = 'profile' | 'details' | 'danger'
type DangerKind = 'deactivate' | 'delete'

const SECTION_IDS: Record<SectionKey, string> = {
  profile: 'kv-profile-section-profile',
  details: 'kv-profile-section-details',
  danger: 'kv-profile-section-danger',
}

export default function ProfilePage() {
  const { t } = useTranslation(['auth', 'common'])
  const { user, school, setUser, logout } = useAuth()
  const { message } = AntApp.useApp()
  const navigate = useNavigate()

  const [activeSection, setActiveSection] = useState<SectionKey>('profile')
  const [editing, setEditing] = useState(false)
  const [profileForm] = Form.useForm<ProfileForm>()
  const [profileLoading, setProfileLoading] = useState(false)
  const [profileError, setProfileError] = useState<string | null>(null)

  const [passwordOpen, setPasswordOpen] = useState(false)
  const [passwordForm] = Form.useForm<PasswordForm>()
  const [passwordLoading, setPasswordLoading] = useState(false)
  const [passwordError, setPasswordError] = useState<string | null>(null)

  const [dangerKind, setDangerKind] = useState<DangerKind | null>(null)
  const [deactivateForm] = Form.useForm<PasswordOnlyForm>()
  const [deleteForm] = Form.useForm<PasswordOnlyForm>()
  const [dangerLoading, setDangerLoading] = useState(false)
  const [dangerError, setDangerError] = useState<string | null>(null)
  const [openGroups, setOpenGroups] = useState<OpenGroup[]>([])

  const [photoOpen, setPhotoOpen] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [progress, setProgress] = useState(0)
  const [photoError, setPhotoError] = useState<string | null>(null)

  const isSA = user?.role === 'SA'
  const navItems: { key: SectionKey; label: string }[] = [
    { key: 'profile', label: t('auth:profile.identityTitle') },
    { key: 'details', label: t('auth:profile.detailsTitle') },
    { key: 'danger', label: t('auth:profile.dangerTitle') },
  ]

  const goToSection = (key: SectionKey) => {
    setActiveSection(key)
    document.getElementById(SECTION_IDS[key])?.scrollIntoView({ block: 'start' })
    document.getElementById(`${SECTION_IDS[key]}-title`)?.focus()
  }

  /* ---------- identity: view → edit → save ---------- */

  const toggleEdit = () => {
    if (editing) {
      setEditing(false)
      setProfileError(null)
      return
    }
    profileForm.setFieldsValue({
      name: user?.name ?? '',
      email: user?.email ?? '',
      current_password: '',
    })
    setProfileError(null)
    setEditing(true)
  }

  const saveProfile = (values: ProfileForm) => {
    const name = values.name.trim()
    const email = values.email.trim().toLowerCase()
    const emailChanged = email !== (user?.email ?? '').toLowerCase()
    const payload: { name: string; email: string; current_password?: string } = { name, email }
    if (emailChanged) payload.current_password = values.current_password ?? ''

    setProfileLoading(true)
    setProfileError(null)
    api.patch<{ user: User }>('/api/auth/profile', payload).then(
      (data) => {
        setUser(data.user)
        profileForm.setFieldValue('current_password', '')
        setProfileLoading(false)
        setEditing(false)
        message.success(t('auth:profile.detailsSaved'))
      },
      (cause: unknown) => {
        setProfileLoading(false)
        if (cause instanceof ApiError && cause.code === 'INVALID_CREDENTIALS') {
          profileForm.setFields([
            { name: 'current_password', errors: [t('common:errors.INVALID_CREDENTIALS')] },
          ])
        } else if (cause instanceof ApiError && cause.code === 'EMAIL_TAKEN') {
          profileForm.setFields([{ name: 'email', errors: [t('common:errors.EMAIL_TAKEN')] }])
        } else {
          setProfileError(errorCode(cause))
        }
      },
    )
  }

  /* ---------- danger zone: password, deactivate, delete ---------- */

  const openPasswordModal = () => {
    passwordForm.resetFields()
    setPasswordError(null)
    setPasswordOpen(true)
  }

  const changePassword = (values: PasswordForm) => {
    setPasswordLoading(true)
    setPasswordError(null)
    api
      .post('/api/auth/change-password', {
        current_password: values.current_password,
        new_password: values.new_password,
      })
      .then(
        () => {
          setPasswordLoading(false)
          passwordForm.resetFields()
          setPasswordOpen(false)
          message.success(t('auth:profile.passwordSaved'))
        },
        (cause: unknown) => {
          setPasswordLoading(false)
          if (cause instanceof ApiError && cause.code === 'INVALID_CREDENTIALS') {
            passwordForm.setFields([
              { name: 'current_password', errors: [t('common:errors.INVALID_CREDENTIALS')] },
            ])
          } else {
            setPasswordError(errorCode(cause))
          }
        },
      )
  }

  const openDanger = (kind: DangerKind) => {
    ;(kind === 'delete' ? deleteForm : deactivateForm).resetFields()
    setDangerError(null)
    setOpenGroups([])
    setDangerKind(kind)
  }

  const confirmDanger = async () => {
    const kind = dangerKind
    if (!kind || dangerLoading) return
    const form = kind === 'delete' ? deleteForm : deactivateForm
    let values: PasswordOnlyForm
    try {
      values = await form.validateFields()
    } catch {
      return // antd renders the field error; the operation never starts
    }

    setDangerLoading(true)
    setDangerError(null)
    setOpenGroups([])
    const path = kind === 'deactivate' ? '/api/auth/deactivate' : '/api/auth/delete-account'
    api.post(path, { current_password: values.current_password }).then(
      async () => {
        setDangerLoading(false)
        setDangerKind(null)
        message.success(t(kind === 'deactivate' ? 'auth:profile.deactivated' : 'auth:profile.deleted'))
        await logout() // best-effort server revoke + clears the local session
        navigate('/login')
      },
      (cause: unknown) => {
        setDangerLoading(false)
        if (cause instanceof ApiError && cause.code === 'INVALID_CREDENTIALS') {
          form.setFields([
            { name: 'current_password', errors: [t('common:errors.INVALID_CREDENTIALS')] },
          ])
          return
        }
        if (cause instanceof ApiError && cause.code === 'HAS_OPEN_GROUPS') {
          const groups = cause.details?.groups
          setOpenGroups(Array.isArray(groups) ? (groups as OpenGroup[]) : [])
        }
        setDangerError(errorCode(cause))
      },
    )
  }

  /* ---------- profile photo (unchanged spec 09 flow) ---------- */

  const openEditor = () => {
    setPhotoError(null)
    setPhotoOpen(true)
  }

  const confirmPhoto = (file: File) => {
    setUploading(true)
    setProgress(0)
    setPhotoError(null)
    const form = new FormData()
    form.append('file', file)
    api
      .uploadWithProgress<{ user: User }>(
        '/api/auth/profile-photo',
        form,
        crypto.randomUUID(),
        (percent) => setProgress(percent),
      )
      .then(
        (data) => {
          setUploading(false)
          setUser(data.user)
          setPhotoOpen(false)
          message.success(t('auth:profile.photoSaved'))
        },
        (cause: unknown) => {
          setUploading(false)
          setProgress(0)
          setPhotoError(errorCode(cause))
        },
      )
  }

  const deletePhoto = () => {
    api.del<{ user: User }>('/api/auth/profile-photo').then(
      (data) => {
        setUser(data.user)
        setPhotoOpen(false)
        message.success(t('auth:profile.photoDeleted'))
      },
      (cause: unknown) => setPhotoError(errorCode(cause)),
    )
  }

  const sectionProps = (key: SectionKey) => ({
    id: SECTION_IDS[key],
    className: 'kv-profile-section',
    'aria-labelledby': `${SECTION_IDS[key]}-title`,
  })

  return (
    <div className="kv-profile">
      <PageHeader title={t('auth:profile.title')} description={t('auth:profile.subtitle')} />

      <div className="kv-profile__layout">
        <nav className="kv-profile-index" aria-label={t('auth:profile.indexLabel')}>
          <p className="kv-profile-index__label">{t('auth:profile.onThisPage')}</p>
          <ul className="kv-profile-index__list">
            {navItems.map((item) => (
              <li key={item.key}>
                <button
                  type="button"
                  className="kv-profile-index__link"
                  aria-current={activeSection === item.key ? 'true' : undefined}
                  aria-controls={SECTION_IDS[item.key]}
                  onClick={() => goToSection(item.key)}
                >
                  {item.label}
                </button>
              </li>
            ))}
          </ul>
          <p className="kv-profile-index__note">{t('auth:profile.indexNote')}</p>
        </nav>

        <div className="kv-profile__content">
          {/* 1 — Identity: read-only until Edit is pressed. */}
          <section {...sectionProps('profile')} className="kv-profile-section kv-profile-identity">
            <header className="kv-profile-section__head">
              <h2 id={`${SECTION_IDS.profile}-title`} className="kv-profile-section__title" tabIndex={-1}>
                {t('auth:profile.identityTitle')}
              </h2>
              <Button
                type="text"
                className="kv-profile-section__action"
                onClick={toggleEdit}
                aria-expanded={editing}
                aria-controls="kv-profile-edit-form"
              >
                {editing ? t('common:actions.cancel') : t('common:actions.edit')}
              </Button>
            </header>

            <div className="kv-profile-identity__body">
              <div className="kv-profile-photo">
                <Avatar size={72} src={user?.photo_url ?? avatarUrl(user?.name ?? '?')}>
                  {user?.name.trim().charAt(0).toUpperCase() || '?'}
                </Avatar>
                <Button size="small" onClick={openEditor}>
                  {t('auth:profile.photoChange')}
                </Button>
              </div>
              <div className="kv-profile-identity__text">
                <p className="kv-profile-identity__name">{user?.name}</p>
                <p className="kv-profile-identity__meta">
                  {user
                    ? `${user.email} · ${t(`common:role.${user.role}`)}${
                        school ? ` · ${school.school_name}` : ''
                      }`
                    : undefined}
                </p>
                <div className="kv-profile-identity__badges">
                  <span className="kv-profile-badge">
                    {t(`common:role.${user?.role ?? 'FASILITATOR'}`)}
                  </span>
                  <span
                    className={`kv-profile-badge ${user?.is_active ? 'is-active' : 'is-inactive'}`}
                  >
                    {t(user?.is_active ? 'common:status.active' : 'common:status.inactive')}
                  </span>
                </div>
              </div>
            </div>

            {photoError ? (
              <Alert
                className="kv-list-error"
                type="error"
                showIcon
                message={t(`common:errors.${photoError}`)}
              />
            ) : null}

            {editing ? (
              <Form<ProfileForm>
                id="kv-profile-edit-form"
                className="kv-profile-edit"
                form={profileForm}
                layout="vertical"
                requiredMark={false}
                onFinish={saveProfile}
              >
                <p className="kv-profile-edit__hint">{t('auth:profile.editHint')}</p>
                <div className="kv-profile-edit__fields">
                  <Form.Item label={t('auth:profile.nameLabel')} name="name" rules={[toRule(checkName, t)]}>
                    <Input autoComplete="name" />
                  </Form.Item>
                  <Form.Item
                    label={t('auth:profile.emailLabel')}
                    name="email"
                    rules={[toRule(checkEmail, t)]}
                  >
                    <Input autoComplete="email" type="email" />
                  </Form.Item>
                  <Form.Item
                    label={t('auth:profile.currentPassword')}
                    name="current_password"
                    dependencies={['email']}
                    extra={t('auth:profile.passwordForEmail')}
                    rules={[
                      ({ getFieldValue }) => ({
                        validator: (_rule, value: string | undefined) => {
                          const next = String(getFieldValue('email') ?? '')
                            .trim()
                            .toLowerCase()
                          const current = (user?.email ?? '').toLowerCase()
                          if (next && next !== current && !value) {
                            return Promise.reject(new Error(t('auth:validation.required')))
                          }
                          return Promise.resolve()
                        },
                      }),
                    ]}
                  >
                    <Input.Password autoComplete="current-password" />
                  </Form.Item>
                </div>
                {profileError ? (
                  <Alert
                    className="kv-list-error"
                    type="error"
                    showIcon
                    message={t(`common:errors.${profileError}`)}
                  />
                ) : null}
                <div className="kv-profile-edit__actions">
                  <Button type="primary" htmlType="submit" loading={profileLoading}>
                    {t('common:actions.save')}
                  </Button>
                  <Button onClick={toggleEdit} disabled={profileLoading}>
                    {t('common:actions.cancel')}
                  </Button>
                </div>
              </Form>
            ) : null}
          </section>

          {/* 2 — Account details: the active email has a real, labeled home. */}
          <section {...sectionProps('details')} className="kv-profile-section">
            <header className="kv-profile-section__head">
              <h2 id={`${SECTION_IDS.details}-title`} className="kv-profile-section__title" tabIndex={-1}>
                {t('auth:profile.detailsTitle')}
              </h2>
            </header>
            <p className="kv-profile-section__hint">{t('auth:profile.detailsHint')}</p>
            <dl className="kv-profile-details">
              <div className="kv-profile-details__row">
                <dt>{t('auth:profile.emailLabel')}</dt>
                <dd className="kv-profile-details__email">{user?.email ?? t('auth:profile.notSet')}</dd>
              </div>
              <div className="kv-profile-details__row">
                <dt>{t('auth:profile.whatsappLabel')}</dt>
                <dd>{user?.wa_number ?? t('auth:profile.notSet')}</dd>
              </div>
              <div className="kv-profile-details__row">
                <dt>{t('auth:profile.roleLabel')}</dt>
                <dd>{t(`common:role.${user?.role ?? 'FASILITATOR'}`)}</dd>
              </div>
              <div className="kv-profile-details__row">
                <dt>{t('auth:profile.schoolLabel')}</dt>
                <dd>{school?.school_name ?? t('auth:profile.notSet')}</dd>
              </div>
              <div className="kv-profile-details__row">
                <dt>{t('auth:profile.statusLabel')}</dt>
                <dd>{t(user?.is_active ? 'common:status.active' : 'common:status.inactive')}</dd>
              </div>
              <div className="kv-profile-details__row">
                <dt>{t('auth:profile.idLabel')}</dt>
                <dd className="kv-profile-details__id">#{user?.id ?? '—'}</dd>
              </div>
            </dl>
          </section>

          {/* 3 — Danger zone: every action asks for the current password. */}
          <section {...sectionProps('danger')} className="kv-profile-section kv-profile-danger">
            <header className="kv-profile-section__head">
              <h2 id={`${SECTION_IDS.danger}-title`} className="kv-profile-section__title" tabIndex={-1}>
                {t('auth:profile.dangerTitle')}
              </h2>
            </header>
            <p className="kv-profile-danger__hint">{t('auth:profile.dangerHint')}</p>

            <div className="kv-profile-danger__row">
              <div>
                <h3 className="kv-profile-danger__name">{t('auth:profile.passwordAction')}</h3>
                <p className="kv-profile-danger__desc">{t('auth:profile.passwordActionHint')}</p>
              </div>
              <Button onClick={openPasswordModal}>{t('auth:profile.passwordAction')}</Button>
            </div>

            {!isSA ? (
              <div className="kv-profile-danger__row">
                <div>
                  <h3 className="kv-profile-danger__name">{t('auth:profile.deactivateAction')}</h3>
                  <p className="kv-profile-danger__desc">{t('auth:profile.deactivateHint')}</p>
                </div>
                <Button danger onClick={() => openDanger('deactivate')}>
                  {t('auth:profile.deactivateAction')}
                </Button>
              </div>
            ) : null}

            {!isSA ? (
              <div className="kv-profile-danger__row">
                <div>
                  <h3 className="kv-profile-danger__name">{t('auth:profile.deleteAction')}</h3>
                  <p className="kv-profile-danger__desc">{t('auth:profile.deleteHint')}</p>
                </div>
                <Button danger onClick={() => openDanger('delete')}>
                  {t('auth:profile.deleteAction')}
                </Button>
              </div>
            ) : null}
          </section>
        </div>
      </div>

      {/* Password change — fields exist only while this modal is open. */}
      <Modal
        open={passwordOpen}
        title={t('auth:profile.passwordAction')}
        footer={null}
        onCancel={() => setPasswordOpen(false)}
        maskClosable={!passwordLoading}
      >
        <Form<PasswordForm>
          className="kv-profile-modal-form"
          form={passwordForm}
          layout="vertical"
          requiredMark={false}
          onFinish={changePassword}
        >
          <Form.Item
            label={t('auth:profile.currentPassword')}
            name="current_password"
            rules={[toRule(checkPassword, t)]}
          >
            <Input.Password autoComplete="current-password" />
          </Form.Item>
          <Form.Item
            label={t('auth:profile.newPassword')}
            name="new_password"
            rules={[toRule(checkPassword, t)]}
            extra={t('auth:register.passwordHint')}
          >
            <Input.Password autoComplete="new-password" />
          </Form.Item>
          <Form.Item
            label={t('auth:profile.confirmPassword')}
            name="confirm"
            dependencies={['new_password']}
            rules={[
              { required: true, message: t('auth:validation.required') },
              ({ getFieldValue }) =>
                toRule(
                  (value) =>
                    value && value !== getFieldValue('new_password')
                      ? 'auth:validation.passwordMismatch'
                      : null,
                  t,
                ),
            ]}
          >
            <Input.Password autoComplete="new-password" />
          </Form.Item>
          {passwordError ? (
            <Alert
              className="kv-list-error"
              type="error"
              showIcon
              message={t(`common:errors.${passwordError}`)}
            />
          ) : null}
          <div className="kv-profile-edit__actions">
            <Button type="primary" htmlType="submit" loading={passwordLoading}>
              {t('common:actions.save')}
            </Button>
            <Button onClick={() => setPasswordOpen(false)} disabled={passwordLoading}>
              {t('common:actions.cancel')}
            </Button>
          </div>
        </Form>
      </Modal>

      {/* Deactivate / delete — typed name for deletion, password for both. */}
      <ConfirmDialog
        open={dangerKind === 'deactivate'}
        danger
        loading={dangerLoading}
        title={t('auth:profile.deactivateTitle')}
        confirmLabel={t('auth:profile.deactivateConfirm')}
        typedText={t('auth:profile.deactivateTyped')}
        onConfirm={confirmDanger}
        onCancel={() => setDangerKind(null)}
      >
        <p>{t('auth:profile.deactivateBody')}</p>
        <Form<PasswordOnlyForm>
          className="kv-profile-modal-form"
          form={deactivateForm}
          layout="vertical"
          requiredMark={false}
        >
          <Form.Item
            label={t('auth:profile.currentPassword')}
            name="current_password"
            rules={[{ required: true, message: t('auth:validation.required') }]}
          >
            <Input.Password autoComplete="current-password" />
          </Form.Item>
        </Form>
        {dangerError ? (
          <Alert
            className="kv-list-error"
            type="error"
            showIcon
            message={t(`common:errors.${dangerError}`)}
          />
        ) : null}
      </ConfirmDialog>

      <ConfirmDialog
        open={dangerKind === 'delete'}
        danger
        loading={dangerLoading}
        title={t('auth:profile.deleteTitle')}
        confirmLabel={t('auth:profile.deleteConfirm')}
        typedText={user?.name}
        onConfirm={confirmDanger}
        onCancel={() => setDangerKind(null)}
      >
        <p>{t('auth:profile.deleteBody')}</p>
        <p className="kv-profile-danger__irreversible">{t('common:confirm.irreversible')}</p>
        <Form<PasswordOnlyForm>
          className="kv-profile-modal-form"
          form={deleteForm}
          layout="vertical"
          requiredMark={false}
        >
          <Form.Item
            label={t('auth:profile.currentPassword')}
            name="current_password"
            rules={[{ required: true, message: t('auth:validation.required') }]}
          >
            <Input.Password autoComplete="current-password" />
          </Form.Item>
        </Form>
        {openGroups.length > 0 ? (
          <>
            <p className="kv-profile-danger__grouplist">{t('auth:profile.openGroups')}</p>
            <ul className="kv-profile-danger__groups">
              {openGroups.map((group) => (
                <li key={group.gid}>{group.session_name}</li>
              ))}
            </ul>
          </>
        ) : null}
        {dangerError ? (
          <Alert
            className="kv-list-error"
            type="error"
            showIcon
            message={t(`common:errors.${dangerError}`)}
          />
        ) : null}
      </ConfirmDialog>

      <PhotoEditorModal
        open={photoOpen}
        hasPhoto={!!user?.photo_url}
        uploading={uploading}
        progress={progress}
        onClose={() => setPhotoOpen(false)}
        onConfirm={confirmPhoto}
        onDelete={deletePhoto}
      />
    </div>
  )
}

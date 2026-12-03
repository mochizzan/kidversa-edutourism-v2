/**
 * FL-03 wizard (one screen): email → reset code → new password → done.
 *
 * The email is captured once and carried in component state; the code is
 * verified by the server before the password step opens, so a wrong/expired
 * code never reaches the password change. `/forgot` and `/reset` both render
 * this component (the latter keeps old links/bookmarks working).
 *
 * Copy is step-aware: the header never keeps an earlier step's instruction
 * alive, and completion is a single "arrival" panel with ONE action — never a
 * second "Sign in" link left behind in the layout footer.
 */
import { useEffect, useRef, useState } from 'react'
import { CheckOutlined } from '@ant-design/icons'
import { Alert, Button, Form, Input } from 'antd'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { api, errorCode } from '../../lib/api'
import { useAuth, type LoginData } from '../../lib/auth'
import AuthLayout from './AuthLayout'
import CodeInput from './CodeInput'
import { toRule } from '../../lib/validation'
import { checkCode, checkEmail, checkPassword } from './validation'

type Step = 'email' | 'code' | 'password' | 'done'

/** Explicit keys — dynamic `step${id}` produced lowercase keys that i18next
 *  could not resolve, so the rail rendered raw `wizard.stepemail` text. */
const STEPS: { id: Exclude<Step, 'done'>; labelKey: string }[] = [
  { id: 'email', labelKey: 'auth:wizard.stepEmail' },
  { id: 'code', labelKey: 'auth:wizard.stepCode' },
  { id: 'password', labelKey: 'auth:wizard.stepPassword' },
]

/** One subtitle per step. The email-step line must not follow the user into
 *  the code, password or completion step — that is what made the old success
 *  screen still talk about a code that had already been used. */
const SUBTITLES: Record<Step, string> = {
  email: 'auth:wizard.subtitle',
  code: 'auth:wizard.subtitleCode',
  password: 'auth:wizard.subtitlePassword',
  done: 'auth:wizard.subtitleDone',
}

export default function PasswordResetWizard() {
  const { t } = useTranslation(['auth', 'common'])
  const { setSession, user } = useAuth()
  const [step, setStep] = useState<Step>('email')
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [codeKey, setCodeKey] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const doneRef = useRef<HTMLHeadingElement>(null)

  // The submit button unmounts with the form. Move focus to the result so the
  // outcome is both visible and announced to assistive tech (WCAG 4.1.3).
  useEffect(() => {
    if (step === 'done') doneRef.current?.focus()
  }, [step])

  const sendCode = async (values: { email: string }) => {
    const normalized = values.email.trim().toLowerCase()
    setError(null)
    setLoading(true)
    try {
      // Always {sent:true} — no account enumeration; mail_failed is an
      // admin-dashboard signal, never a top-level error on this public route.
      await api.post<{ sent: true }>('/api/auth/forgot', { email: normalized })
      setEmail(normalized)
      setCode('')
      // Remount the code form so a resent code starts with empty boxes.
      setCodeKey((current) => current + 1)
      setStep('code') // the code form opens immediately, on the same page
    } catch (cause) {
      setError(errorCode(cause))
    } finally {
      setLoading(false)
    }
  }

  const verifyCode = async (values: { code: string }) => {
    const normalized = values.code.replace(/\s/g, '')
    setError(null)
    setLoading(true)
    try {
      await api.post<{ verified: true }>('/api/auth/reset/verify', {
        email,
        code: normalized,
      })
      setCode(normalized)
      setStep('password')
    } catch (cause) {
      setError(errorCode(cause))
    } finally {
      setLoading(false)
    }
  }

  const changePassword = async (values: { new_password: string }) => {
    setError(null)
    setLoading(true)
    try {
      await api.post('/api/auth/reset', { email, code, new_password: values.new_password })
      setStep('done')
    } catch (cause) {
      const causeCode = errorCode(cause)
      if (causeCode === 'RESET_USED') {
        // The code may already have been used by a retry; log in with the NEW
        // password. A session proves the reset succeeded (06 §3).
        try {
          const data = await api.post<LoginData>('/api/auth/login', {
            email,
            password: values.new_password,
          })
          setSession(data)
          setStep('done')
          return
        } catch {
          // Login refused → the code really was consumed; show RESET_USED.
        }
      }
      setError(causeCode)
    } finally {
      setLoading(false)
    }
  }

  const backToEmail = () => {
    setError(null)
    setStep('email')
  }

  const backToCode = () => {
    setError(null)
    setStep('code')
  }

  const steps = (
    <ol className="kv-wizard__steps" aria-label={t('auth:wizard.progress')}>
      {STEPS.map((item, index) => {
        const active = step === item.id
        const complete = STEPS.findIndex((s) => s.id === step) > index || step === 'done'
        return (
          <li
            key={item.id}
            className={`kv-wizard__step${active ? ' is-active' : ''}${complete ? ' is-complete' : ''}`}
            aria-current={active ? 'step' : undefined}
          >
            <span className="kv-wizard__step-marker" aria-hidden="true">
              {complete ? <CheckOutlined /> : index + 1}
            </span>
            <span className="kv-wizard__step-label">{t(item.labelKey)}</span>
          </li>
        )
      })}
    </ol>
  )

  const alert = error ? (
    <div id="kv-wizard-error">
      <Alert className="kv-auth__alert" type="error" showIcon message={t(`common:errors.${error}`)} />
    </div>
  ) : null

  const isDone = step === 'done'
  // The RESET_USED fallback really signed the user in — offering "Sign in"
  // there would be a second contradiction. Send them straight to the app.
  const subtitleKey = isDone && user ? 'auth:wizard.subtitleDoneAuthed' : SUBTITLES[step]

  return (
    <AuthLayout
      title={isDone ? t('auth:wizard.doneTitle') : t('auth:wizard.title')}
      subtitle={t(subtitleKey)}
      slide="forgot"
      footer={isDone ? undefined : <Link to="/login">{t('auth:login.submit')}</Link>}
    >
      {!isDone ? steps : null}

      {step === 'email' ? (
        <Form layout="vertical" requiredMark={false} onFinish={sendCode}>
          <Form.Item
            label={t('auth:wizard.email')}
            name="email"
            initialValue={email}
            extra={t('auth:wizard.emailHint')}
            rules={[toRule(checkEmail, t)]}
          >
            <Input type="email" autoComplete="email" autoFocus placeholder="nama@contoh.id" />
          </Form.Item>
          {alert}
          <Button type="primary" htmlType="submit" block loading={loading} className="kv-auth__submit">
            {t('auth:wizard.sendCode')}
          </Button>
        </Form>
      ) : null}

      {step === 'code' ? (
        <Form key={codeKey} layout="vertical" requiredMark={false} onFinish={verifyCode}>
          <p className="kv-wizard__recipient">{t('auth:wizard.codeSent', { email })}</p>
          <Form.Item
            label={t('auth:wizard.code')}
            name="code"
            initialValue={code}
            extra={t('auth:wizard.codeHint')}
            validateTrigger="onSubmit"
            rules={[toRule(checkCode, t)]}
          >
            <CodeInput
              label={t('auth:wizard.code')}
              characterLabel={(position, total) => t('auth:wizard.codeBox', { n: position, total })}
              aria-invalid={error ? true : undefined}
              errorId={error ? 'kv-wizard-error' : undefined}
              autoFocus
            />
          </Form.Item>
          {alert}
          <Button type="primary" htmlType="submit" block loading={loading} className="kv-auth__submit">
            {t('auth:wizard.verify')}
          </Button>
          <div className="kv-wizard__recovery">
            <p className="kv-wizard__recovery-hint">{t('auth:wizard.resendHint')}</p>
            <Button
              type="default"
              block
              onClick={() => void sendCode({ email })}
              disabled={loading}
              className="kv-wizard__resend"
            >
              {t('auth:wizard.resend')}
            </Button>
            <Button type="link" size="small" onClick={backToEmail} disabled={loading} className="kv-wizard__text-link">
              {t('auth:wizard.changeEmail')}
            </Button>
          </div>
        </Form>
      ) : null}

      {step === 'password' ? (
        <Form layout="vertical" requiredMark={false} onFinish={changePassword}>
          <Form.Item
            label={t('auth:wizard.newPassword')}
            name="new_password"
            rules={[toRule(checkPassword, t)]}
            extra={t('auth:register.passwordHint')}
          >
            <Input.Password autoComplete="new-password" autoFocus />
          </Form.Item>
          <Form.Item
            label={t('auth:wizard.confirmPassword')}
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
          {alert}
          <Button type="primary" htmlType="submit" block loading={loading} className="kv-auth__submit">
            {t('auth:wizard.submit')}
          </Button>
          <div className="kv-wizard__recovery">
            <Button type="link" size="small" onClick={backToCode} disabled={loading} className="kv-wizard__text-link">
              {t('auth:wizard.changeCode')}
            </Button>
          </div>
        </Form>
      ) : null}

      {isDone ? (
        <div className="kv-auth__done">
          <span className="kv-auth__done-mark" aria-hidden="true">
            <CheckOutlined />
          </span>
          <h2 className="kv-auth__done-lead" ref={doneRef} tabIndex={-1}>
            {t('auth:wizard.doneMessage')}
          </h2>
          <Link to={user ? '/' : '/login'} className="kv-auth__done-cta">
            {user ? t('auth:wizard.doneDashboard') : t('auth:login.submit')}
          </Link>
        </div>
      ) : null}
    </AuthLayout>
  )
}

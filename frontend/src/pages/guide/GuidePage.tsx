/**
 * Role-specific guide dashboard.
 *
 * A field-manual layout, deliberately different from the CRUD pages: a
 * chapter rail on the left (the steps really are a sequence) and one
 * instruction sheet at a time on the right. Every visible string comes from
 * the `guide` locale namespace; only order, images and links live in
 * `content.ts`.
 */
import { useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Link, Navigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useAuth, type Role } from '../../lib/auth'
import { guideForRole, type GuideStepDef } from './content'
import { guidePathForRole } from './shared'
import './guide.css'

export function GuideIndexRedirect() {
  const { user } = useAuth()
  return <Navigate to={guidePathForRole(user?.role)} replace />
}

export interface GuidePageProps {
  role: Role
}

type GuideKey = 'facilitator' | 'admin' | 'superAdmin'
type Translate = (key: string, options?: Record<string, unknown>) => string

/** i18next returns arrays as objects, so read them through a typed wrapper. */
function useGuideText(key: GuideKey) {
  const { t } = useTranslation('guide')
  const translate = t as unknown as Translate
  return {
    text: (path: string) => translate(`${key}.${path}`),
    ui: (path: string, values?: Record<string, unknown>) =>
      translate(`ui.${path}`, values),
    bullets: (stepId: string): string[] => {
      const value = translate(`${key}.steps.${stepId}.bullets`, {
        returnObjects: true,
      }) as unknown
      return Array.isArray(value) ? value.map(String) : []
    },
  }
}

export default function GuidePage({ role }: GuidePageProps) {
  const guide = guideForRole(role)
  const { t } = useTranslation('guide')
  const { text, ui, bullets } = useGuideText(guide.key)
  const [activeIndex, setActiveIndex] = useState(0)
  const stepRefs = useRef<Array<HTMLButtonElement | null>>([])

  const steps = useMemo(
    () => guide.sections.flatMap((section) => section.steps),
    [guide],
  )

  const active = steps[Math.min(activeIndex, steps.length - 1)]
  const activeNumber = activeIndex + 1

  function focusStep(index: number) {
    const next = (index + steps.length) % steps.length
    setActiveIndex(next)
    stepRefs.current[next]?.focus()
  }

  function onStepKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowRight':
        event.preventDefault()
        focusStep(index + 1)
        break
      case 'ArrowUp':
      case 'ArrowLeft':
        event.preventDefault()
        focusStep(index - 1)
        break
      case 'Home':
        event.preventDefault()
        focusStep(0)
        break
      case 'End':
        event.preventDefault()
        focusStep(steps.length - 1)
        break
    }
  }

  return (
    <main className="kv-guide">
      <header className="kv-guide__masthead">
        <div className="kv-guide__masthead-inner">
          <span className="kv-guide__badge">
            {ui('roleLabel', { role: t(`common:role.${role}`) })}
          </span>
          <h1 className="kv-guide__title">{text('title')}</h1>
          <p className="kv-guide__desc">{text('description')}</p>
        </div>
      </header>

      <div className="kv-guide__body">
        <nav className="kv-guide__nav" aria-label={ui('chapters')}>
          <p className="kv-guide__nav-head">{ui('chapters')}</p>
          {guide.sections.map((section) => (
            <section className="kv-guide__section" key={section.id}>
              <h2 className="kv-guide__section-title">
                {text(`sections.${section.id}.title`)}
              </h2>
              <ol className="kv-guide__steps">
                {section.steps.map((step) => {
                  const index = steps.findIndex((candidate) => candidate.id === step.id)
                  const current = index === activeIndex
                  return (
                    <li key={step.id}>
                      <button
                        ref={(node) => {
                          stepRefs.current[index] = node
                        }}
                        type="button"
                        className={`kv-guide__step${current ? ' is-current' : ''}`}
                        aria-current={current ? 'step' : undefined}
                        onClick={() => setActiveIndex(index)}
                        onKeyDown={(event) => onStepKey(event, index)}
                      >
                        <span className="kv-guide__step-num" aria-hidden="true">
                          {String(index + 1).padStart(2, '0')}
                        </span>
                        <span className="kv-guide__step-label">
                          {text(`steps.${step.id}.title`)}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ol>
            </section>
          ))}
        </nav>

        <article className="kv-guide__article" key={active.id}>
          <div className="kv-guide__article-inner">
            <header className="kv-guide__article-head">
              <span className="kv-guide__numeral" aria-hidden="true">
                {String(activeNumber).padStart(2, '0')}
              </span>
              <div className="kv-guide__head-copy">
                <p className="kv-guide__step-meta">
                  {ui('step', { current: activeNumber, total: steps.length })}
                </p>
                <h2 className="kv-guide__step-title">
                  {text(`steps.${active.id}.title`)}
                </h2>
              </div>
            </header>

            <StepFigure
              step={active}
              label={ui('screenshot')}
              caption={text(`steps.${active.id}.shotCaption`)}
            />

            <ul className="kv-guide__bullets">
              {bullets(active.id).map((bullet, index) => (
                <li key={index}>{bullet}</li>
              ))}
            </ul>

            <aside className="kv-guide__tip" aria-label={ui('remember')}>
              <span className="kv-guide__tip-label">{ui('remember')}</span>
              <p>{text(`steps.${active.id}.tip`)}</p>
            </aside>

            <footer className="kv-guide__article-foot">
              {active.href && (
                <Link className="kv-guide__page-link" to={active.href}>
                  {ui('openPage')}
                </Link>
              )}
              <div className="kv-guide__pager" aria-label={ui('stepNav')}>
                <button
                  type="button"
                  className="kv-guide__pager-btn"
                  disabled={activeIndex === 0}
                  onClick={() => setActiveIndex(activeIndex - 1)}
                >
                  {ui('previous')}
                </button>
                <button
                  type="button"
                  className="kv-guide__pager-btn is-next"
                  disabled={activeIndex === steps.length - 1}
                  onClick={() => setActiveIndex(activeIndex + 1)}
                >
                  {ui('next')}
                </button>
              </div>
            </footer>
          </div>
        </article>
      </div>
    </main>
  )
}

function StepFigure({
  step,
  label,
  caption,
}: {
  step: GuideStepDef
  label: string
  caption: string
}) {
  if (!step.shot) return null
  return (
    <figure className="kv-guide__figure">
      <div className="kv-guide__figure-frame">
        <span className="kv-guide__figure-label" aria-hidden="true">
          {label}
        </span>
        <img src={step.shot} alt={caption} loading="lazy" />
      </div>
      <figcaption className="kv-guide__figcaption">{caption}</figcaption>
    </figure>
  )
}

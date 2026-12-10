/**
 * A4 fixed report view (spec F-12 / F-12.1, FL-13).
 *
 * Contract (frozen, contracts file): DEFAULT export `ReportView({ data })`
 * rendering the root `<div id="report-a4" class="report-a4">` that
 * `export.ts` grabs. PLAIN CSS only — no antd inside the A4 node (spec, not
 * laziness); labels are hard-coded Indonesian because report content is
 * ID-only regardless of UI language.
 *
 * The block structure follows the supplied wireframe (header seals + title;
 * portrait/badges | identity/assessment; missions | narrative; signature),
 * dressed as a finished A4 keepsake: Kidversa brand palette, real iconography,
 * 0–3 level chips drawn as translucent highlighter swipes, and designed empty
 * states for every optional slot.
 *
 * Single-page scale: the content node is measured against the 277mm sheet and
 * uniformly scaled down when it exceeds one page. The overflow notice is
 * PREVIEW-ONLY chrome: ReportView reports the condition upward and the shared
 * ReportPreview renders it OUTSIDE `#report-a4`, so PNG/PDF captures (which
 * grab `#report-a4`) never contain UI warnings. No auto-pagination.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import './report.css'
import type { ReportData } from './types'

/** 0=Belum, 1=Mulai, 2=Bisa, 3=Mandiri — a stored level, never a 1–4 star rating. */
const LEVEL_LABELS = ['Belum', 'Mulai', 'Bisa', 'Mandiri']

const EM_DASH = '—'

function text(value: string | null | undefined): string {
  return value || EM_DASH
}

/**
 * Footer credits: the Kidversa brand and the active tenant/school that owns
 * the session. The child's registered school is shown ONLY in the profile
 * card — it can differ from the tenant and is deliberately not credited here.
 * A tenant literally named "Kidversa" is deduped instead of printed twice.
 */
function creditNames(data: ReportData): string[] {
  const names: string[] = []
  const seen = new Set<string>()
  for (const raw of ['Kidversa', data.session.school_name]) {
    const name = (raw ?? '').trim()
    const key = name.toLowerCase()
    if (!key || seen.has(key)) continue
    seen.add(key)
    names.push(name)
  }
  return names
}

/** Small line icons, decorative only — every symbol is paired with text. */
const ICONS = {
  user: (
    <>
      <circle cx="12" cy="8" r="3.5" />
      <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
    </>
  ),
  trophy: (
    <>
      <path d="M8 4h8v5a4 4 0 0 1-8 0V4Z" />
      <path d="M8 6H5v2a3 3 0 0 0 3 3M16 6h3v2a3 3 0 0 1-3 3" />
      <path d="M12 13v4M9 20h6M10.5 17h3" />
    </>
  ),
  check: <path d="m5 12 4.5 4.5L19 7" />,
  sparkle: (
    <>
      <path d="M11 3.5 12.9 9l5.5 1.9-5.5 1.9L11 18.3 9.1 12.8 3.6 10.9 9.1 9 11 3.5Z" />
      <path d="M18.5 16.5 19.3 19l2.2.8-2.2.8-.8 2.4-.8-2.4-2.2-.8 2.2-.8.8-2.5Z" />
    </>
  ),
  photo: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <circle cx="8.5" cy="9" r="1.8" />
      <path d="m4 17 5-5 3.5 3.5L16 12l4 5" />
    </>
  ),
  star: <path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9L12 3.5Z" />,
  list: (
    <>
      <rect x="4" y="3.5" width="16" height="17" rx="2.5" />
      <path d="m8 9 1.4 1.4L11.5 8M8 15l1.4 1.4L11.5 14" />
      <path d="M14 9h2.5M14 15h2.5" />
    </>
  ),
  pin: (
    <>
      <path d="M12 21s6.2-5.8 6.2-10.6a6.2 6.2 0 1 0-12.4 0C5.8 15.2 12 21 12 21Z" />
      <circle cx="12" cy="10.2" r="2.1" />
    </>
  ),
} as const

type IconName = keyof typeof ICONS

function UiIcon({ name, className }: { name: IconName; className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {ICONS[name]}
    </svg>
  )
}

interface ImageProps {
  src: string
  alt: string
}

/**
 * Honest image gate: a placeholder covers the box until `onLoad` (never a
 * half-rendered file), a 10s timeout or error switches to a retry affordance
 * that re-requests the same `/uploads/…` URL with a cache-buster.
 */
function ReportImage({ src, alt }: ImageProps) {
  const [nonce, setNonce] = useState(0)
  // State is keyed by the requested URL, so a src/retry change re-opens the
  // gate without any state reset inside an effect.
  const [readyUrl, setReadyUrl] = useState<string | null>(null)
  const [failedUrl, setFailedUrl] = useState<string | null>(null)

  const url = nonce === 0 ? src : `${src}${src.includes('?') ? '&' : '?'}r=${nonce}`
  const ready = readyUrl === url
  const failed = !ready && failedUrl === url

  useEffect(() => {
    const timer = window.setTimeout(() => setFailedUrl(url), 10000)
    return () => window.clearTimeout(timer)
  }, [url])

  return (
    <span className={`ra-img${ready ? ' is-ready' : ''}`}>
      <img src={url} alt={alt} onLoad={() => setReadyUrl(url)} onError={() => setFailedUrl(url)} />
      {!ready && (
        <span className="ra-img__ph">
          {!failed && 'Memuat…'}
          {failed && (
            <button type="button" onClick={() => setNonce((n) => n + 1)}>
              Coba lagi
            </button>
          )}
        </span>
      )}
    </span>
  )
}

interface Badge {
  name: string
  image_url: string
}

/** One half of the two-icon badge plate (wireframe "IKON 1 / IKON 2"). */
function BadgeTile({ badge }: { badge: Badge }) {
  return (
    <div className="ra-badge">
      <span className="ra-badge__medal">
        {badge.image_url ? (
          <ReportImage src={badge.image_url} alt={`Badge ${badge.name}`} />
        ) : (
          <UiIcon name="star" className="ra-badge__icon" />
        )}
      </span>
    </div>
  )
}

/** Shared, designed empty state used by every optional slot on the sheet. */
function EmptyState({
  icon,
  title,
  hint,
  variant,
}: {
  icon: IconName
  title: string
  hint: string
  variant: 'photo' | 'badges' | 'table' | 'missions' | 'narrative'
}) {
  return (
    <div className={`ra-empty ra-empty--${variant}`}>
      <span className="ra-empty__icon">
        <UiIcon name={icon} />
      </span>
      <span className="ra-empty__title">{title}</span>
      <span className="ra-empty__hint">{hint}</span>
    </div>
  )
}

interface ReportViewProps {
  data: ReportData
  /** Preview-only: notified when the content was shrunk to fit one page. */
  onOverflowChange?: (overflow: boolean) => void
}

export default function ReportView({ data, onOverflowChange }: ReportViewProps) {
  const sheetRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const [fit, setFit] = useState(1)
  const overflowCbRef = useRef(onOverflowChange)

  // Scale-to-fit: uniform shrink when the natural content exceeds the 277mm
  // sheet; transform never changes layout size, so measurement cannot loop.
  useLayoutEffect(() => {
    overflowCbRef.current = onOverflowChange
    const content = contentRef.current
    const sheet = sheetRef.current
    if (!content || !sheet) return
    const update = () => {
      const available = sheet.clientHeight
      const natural = content.offsetHeight
      const nextFit = natural <= available + 1 ? 1 : available / natural
      setFit(nextFit)
      overflowCbRef.current?.(nextFit < 1)
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(content)
    return () => observer.disconnect()
  }, [onOverflowChange])

  const overflow = fit < 1
  const hasTopicBadge = Boolean(data.badges?.topic)
  const hasProgramBadge = Boolean(data.badges?.program)
  const hasBadge = hasTopicBadge || hasProgramBadge
  const narrativeText = data.narrative?.text
  const credits = creditNames(data)
  // The notice belongs to the session's year, not the wall clock: re-exporting
  // an old report must not silently change its copyright line.
  const creditYear = data.session.date.slice(0, 4)

  return (
    <div id="report-a4" className="report-a4">
      {/* No UI chrome here: everything inside this node is captured by export.ts. */}
      <div className="report-a4__sheet" ref={sheetRef}>
        <div
          className="report-a4__content"
          ref={contentRef}
          style={overflow ? { transform: `scale(${fit})` } : undefined}
        >
          {/* ── header: session logo / title plate / Kidversa seal ────────── */}
          <header className="ra-head">
            {/*
             * The 19mm grid column is structural and always stays; with no
             * session logo the empty state is a literal blank — no monogram,
             * no box, no caption. The uploaded logo is the per-session brand.
             */}
            {data.session.logo_url ? (
              <div className="ra-school-seal">
                <ReportImage src={data.session.logo_url} alt="Logo sesi" />
              </div>
            ) : null}
            <div className="ra-head__main">
              <h1 className="ra-title">Rapor Kegiatan</h1>
              <p className="ra-desc">
                Ringkasan hasil belajar <span className="ra-desc__name">{data.child.name}</span> dalam
                sesi <span className="ra-desc__session">{data.session.name}</span>.
              </p>
              <div className="ra-pills">
                <span className="ra-pill ra-pill--topic">
                  <UiIcon name="star" />
                  <span>{data.topic.name}</span>
                </span>
                <span className="ra-pill">
                  <UiIcon name="pin" />
                  <span>{text(data.session.location)}</span>
                </span>
                <span className="ra-pill">{data.session.date}</span>
              </div>
              <p className="ra-meta">
                <span>{text(data.child.school)}</span>
                <span>{data.program.name}</span>
              </p>
            </div>
            <div className="ra-brand">
              <img src="/logo.png" alt="" />
              <span className="ra-sr-only">Kidversa EduTourism</span>
            </div>
          </header>

          {!data.complete && (
            <div className="ra-banner" role="status">
              Rapor belum lengkap — {data.missing.length} kegiatan belum dinilai
              {data.missing.length > 0 ? `: ${data.missing.map((m) => m.name).join(', ')}` : '.'}
            </div>
          )}

          {/* ── upper block: portrait + badges | identity + assessment ──── */}
          <section className="ra-top" aria-label="Ringkasan kegiatan">
            <div className="ra-col ra-col--left">
              <figure className="ra-photo">
                {data.candidate_photo && <h2 className="ra-sr-only">Foto Utama</h2>}
                <div className="ra-photo__frame">
                  {data.candidate_photo ? (
                    <ReportImage src={data.candidate_photo.url} alt={`Foto utama ${data.child.name}`} />
                  ) : (
                    <EmptyState
                      icon="photo"
                      title="Belum ada foto"
                      hint="Foto kegiatan muncul di sini setelah diunggah."
                      variant="photo"
                    />
                  )}
                </div>
                <figcaption className="ra-photo__caption">
                  <UiIcon name="star" />
                  <span>{data.child.name}</span>
                </figcaption>
              </figure>

              <div className="ra-card ra-badges-card">
                {hasBadge ? (
                  <h2 className="ra-card__label">
                    <UiIcon name="trophy" />
                    Badge
                  </h2>
                ) : (
                  <div className="ra-card__label">
                    <UiIcon name="trophy" />
                    Badge
                  </div>
                )}
                {hasBadge ? (
                  <div className="ra-badges">
                    {hasTopicBadge && <BadgeTile badge={data.badges.topic!} />}
                    {hasProgramBadge && <BadgeTile badge={data.badges.program!} />}
                  </div>
                ) : (
                  <EmptyState
                    icon="trophy"
                    title="Belum ada badge"
                    hint="Badge tampil setelah kegiatan selesai."
                    variant="badges"
                  />
                )}
              </div>
            </div>

            <div className="ra-col ra-col--right">
              <div className="ra-card ra-profile-card">
                <h2 className="ra-card__label">
                  <UiIcon name="user" />
                  Profil Anak
                </h2>
                <dl className="ra-profile__list">
                  <div className="ra-profile__row">
                    <dt>Nama</dt>
                    <dd>{data.child.name}</dd>
                  </div>
                  {data.group && (
                    <div className="ra-profile__row">
                      <dt>Kelompok</dt>
                      <dd>{data.group.name}</dd>
                    </div>
                  )}
                  <div className="ra-profile__row">
                    <dt>Usia</dt>
                    <dd>{data.child.age} tahun</dd>
                  </div>
                  <div className="ra-profile__row">
                    <dt>Sekolah</dt>
                    <dd>{text(data.child.school)}</dd>
                  </div>
                </dl>
              </div>

              <div className="ra-table-card">
                <div className="ra-table-card__bar">
                  <h2 className="ra-card__label">
                    <UiIcon name="list" />
                    Penilaian
                  </h2>
                  <span className="ra-table-card__count">{data.outcomes.length} kegiatan</span>
                </div>
                <table className="ra-table">
                  <caption className="ra-sr-only">Nama kegiatan dan tingkat pencapaian</caption>
                  <thead>
                    <tr>
                      <th scope="col">Nama Kegiatan</th>
                      <th scope="col" className="ra-table__level">
                        Tingkat
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.outcomes.length === 0 ? (
                      <tr>
                        <td colSpan={2} className="ra-table__blank">
                          <EmptyState
                            icon="list"
                            title="Belum ada penilaian"
                            hint="Tingkat kegiatan tampil setelah dinilai fasilitator."
                            variant="table"
                          />
                        </td>
                      </tr>
                    ) : (
                      data.outcomes.map((outcome) => (
                        <tr key={outcome.said}>
                          <th scope="row" className="ra-table__activity">
                            <span className="ra-table__name">{outcome.activity_name}</span>
                            <span className="ra-table__detail">
                              <span className="ra-indicator">{text(outcome.indicator)}</span>
                              {outcome.note && <span className="ra-note">{outcome.note}</span>}
                            </span>
                          </th>
                          <td className="ra-table__level">
                            {Number.isInteger(outcome.level) &&
                            outcome.level >= 0 &&
                            outcome.level <= 3 ? (
                              <span className="ra-level" data-level={outcome.level}>
                                <span className="ra-level__swatch" aria-hidden="true" />
                                <span className="ra-level__text">{LEVEL_LABELS[outcome.level]}</span>
                              </span>
                            ) : (
                              EM_DASH
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          {/* ── lower block: missions | AI narrative ─────────────────────── */}
          <section className="ra-bottom" aria-label="Misi dan narasi">
            <div className="ra-card ra-missions-card">
              <h2 className="ra-card__label">
                <UiIcon name="check" />
                Misi
              </h2>
              {data.missions.length > 0 ? (
                <ol className="ra-missions">
                  {data.missions.map((mission) => (
                    <li key={mission.mission_id}>
                      <span className="ra-missions__box" aria-hidden="true">
                        <UiIcon name="check" />
                      </span>
                      <span className="ra-missions__name">{mission.name}</span>
                    </li>
                  ))}
                </ol>
              ) : (
                <EmptyState
                  icon="list"
                  title="Belum ada misi"
                  hint="Misi kegiatan akan tampil di sini."
                  variant="missions"
                />
              )}
            </div>

            <div className="ra-card ra-narrative-card">
              <h2 className="ra-card__label">
                <UiIcon name="sparkle" />
                Narasi
              </h2>
              {narrativeText ? (
                <blockquote className="ra-quote">
                  <p className="ra-narrative">{narrativeText}</p>
                </blockquote>
              ) : (
                <EmptyState
                  icon="sparkle"
                  title="Belum ada narasi"
                  hint="Cerita kegiatan akan muncul setelah disusun."
                  variant="narrative"
                />
              )}
            </div>
          </section>

          {/* ── footer: facsimile signature ──────────────────────────────── */}
          <footer className="ra-sign">
            <div className="ra-sign__note">
              <span>Dokumen rapor · {data.session.name} · {data.session.date}</span>
            </div>
            <div className="ra-sign__block">
              <div className="ra-sign__head">
                <span>{data.attestation.role}</span>
              </div>
              <div className="ra-sign__date">TGL {data.session.date}</div>
              {/* Blank rule — intentionally left open for a handwritten signature. */}
              <div className="ra-sign__space" aria-hidden="true" />
              <div className="ra-sign__name">{data.attestation.name}</div>
            </div>
            <div className="ra-sign__copyright">
              {credits.map((name) => (
                <span key={name}>© {creditYear} {name}</span>
              ))}
            </div>
          </footer>
        </div>
      </div>
    </div>
  )
}

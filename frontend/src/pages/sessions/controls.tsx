/**
 * Shared F4 controls: active-child multi-picker with search (session-create
 * groups + group member add), active-facilitator owner picker, and the
 * consent status tag (never colour alone — label always rendered).
 */
import { useMemo, type ReactNode, type Ref } from 'react'
import { Select, Typography, type RefSelectProps } from 'antd'
import { useTranslation } from 'react-i18next'
import { useAuth } from '../../lib/auth'
import { useListLoader } from '../../lib/list'
import StatusPill from '../../components/StatusPill'
import {
  consentStatusLabel,
  type ChildRow,
  type FacilitatorRow,
} from '../../lib/session-contracts'

export interface ChildPickerProps {
  /** Active children (parent fetches once — also used for names in copy flow). */
  rows: ChildRow[]
  value: number[]
  onChange: (childIds: number[]) => void
  /** Children already chosen in another group / already members — disabled with reason. */
  excludeIds?: number[]
  disabled?: boolean
  /** DOM id forwarded to the combobox input, so a visible <label htmlFor> names it. */
  id?: string
  /** Accessible name when the picker has no visible <label>. */
  ariaLabel?: string
  /** Helper-text id announced with the combobox. */
  ariaDescribedBy?: string
  ariaInvalid?: boolean
  /** At least one selection is needed to submit the surrounding form. */
  required?: boolean
  /**
   * Custom option row. The option's string label still drives search, so the
   * visible row can carry the school, age and a blocked reason without
   * breaking type-ahead.
   */
  renderOption?: (child: ChildRow, state: { disabled: boolean }) => ReactNode
  /** Ref to focus the combobox when a dialog opens. */
  selectRef?: Ref<RefSelectProps>
}

export function ChildPicker({
  rows,
  value,
  onChange,
  excludeIds = [],
  disabled = false,
  id,
  ariaLabel,
  ariaDescribedBy,
  ariaInvalid = false,
  required = false,
  renderOption,
  selectRef,
}: ChildPickerProps) {
  const { t } = useTranslation('session')
  const excluded = new Set(excludeIds)
  // The custom row is looked up by value; a Map keeps that O(1) while typing.
  const byId = useMemo(() => new Map(rows.map((child) => [child.id, child])), [rows])
  return (
    <Select
      ref={selectRef}
      id={id}
      mode="multiple"
      allowClear
      showSearch
      aria-label={ariaLabel}
      aria-describedby={ariaDescribedBy}
      aria-invalid={ariaInvalid || undefined}
      aria-required={required || undefined}
      filterOption={(input, option) =>
        String(option?.label ?? '')
          .toLowerCase()
          .includes(input.toLowerCase())
      }
      value={value}
      onChange={onChange}
      disabled={disabled}
      placeholder={t('form.childrenPlaceholder')}
      maxTagCount="responsive"
      listHeight={renderOption ? 264 : undefined}
      listItemHeight={renderOption ? 44 : undefined}
      classNames={renderOption ? { popup: { root: 'kv-child-picker-dropdown' } } : undefined}
      optionRender={
        renderOption
          ? (option) => {
              const child = byId.get(Number(option.data.value))
              return child
                ? renderOption(child, { disabled: Boolean(option.data.disabled) })
                : option.label
            }
          : undefined
      }
      options={rows.map((child) => ({
        value: child.id,
        label: `${child.name} · ${child.school}`,
        // Already chosen elsewhere → blocked (client-side CHILD_DUPLICATE dedup).
        disabled: excluded.has(child.id) && !value.includes(child.id),
      }))}
    />
  )
}

export interface OwnerPickerProps {
  value: number | null
  onChange: (childId: number | null) => void
  allowClear?: boolean
  disabled?: boolean
  /** DOM id so a visible <label htmlFor> names the combobox. */
  id?: string
  /** Accessible name when no visible <label> is associated. */
  ariaLabel?: string
}

export function OwnerPicker({
  value,
  onChange,
  allowClear = true,
  disabled = false,
  id,
  ariaLabel,
}: OwnerPickerProps) {
  const { t } = useTranslation('session')
  const { school } = useAuth()
  const { rows, loading } = useListLoader<FacilitatorRow>('/api/users', {
    role: 'FASILITATOR',
    is_active: true,
    per_page: 1000,
  })
  // SA sees cross-school rows; an owner must belong to the ACTIVE school.
  const own = rows.filter((user) => user.school_id === school?.id)
  return (
    <Select
      id={id}
      showSearch
      allowClear={allowClear}
      aria-label={ariaLabel}
      filterOption={(input, option) =>
        String(option?.label ?? '')
          .toLowerCase()
          .includes(input.toLowerCase())
      }
      value={value ?? undefined}
      onChange={(next) => onChange(next ?? null)}
      disabled={disabled}
      loading={loading}
      placeholder={t('form.ownerPlaceholder')}
      options={own.map((user) => ({ value: user.id, label: `${user.name} · ${user.email}` }))}
    />
  )
}

/** Inline field-error text (antd danger token = palette coral — never colour alone: it is a message). */
export function FormError({ children }: { children: string }) {
  return (
    <Typography.Text type="danger" style={{ display: 'block', fontSize: 11, lineHeight: '16px', margin: '4px 0 0' }}>
      {children}
    </Typography.Text>
  )
}

export function ConsentTag({ status }: { status: string }) {
  const { t } = useTranslation('session')
  const tone = status === 'SETUJU' ? 'positive' : status === 'DITOLAK' ? 'attention' : 'neutral'
  return <StatusPill tone={tone}>{consentStatusLabel(t, status)}</StatusPill>
}

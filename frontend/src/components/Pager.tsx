/**
 * Server-side paging controls (spec 02§3 decision 25): the list page holds
 * only the active server page; this component renders the 20/50/100/1000
 * page-size selector and the pager driven by `meta.total`. Changing filters
 * resets the page to 1 in the owning page; changing page size resets to 1 here.
 *
 * On phones (≤576px) antd's compact `simple` layout takes over so numbered
 * pages do not crowd the bar; the media query is live, so resizing flips it.
 */
import { useEffect, useState } from 'react'
import { Pagination } from 'antd'
import { useTranslation } from 'react-i18next'

const PAGE_SIZES = [20, 50, 100, 1000]
const SIMPLE_QUERY = '(max-width: 576px)'

/** The project's only matchMedia hook: subscribes to changes, not just mount. */
function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
    return window.matchMedia(query).matches
  })

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const list = window.matchMedia(query)
    const update = (event: MediaQueryListEvent | MediaQueryList) => setMatches(event.matches)
    update(list)
    if (typeof list.addEventListener === 'function') {
      const listener = (event: MediaQueryListEvent) => update(event)
      list.addEventListener('change', listener)
      return () => list.removeEventListener('change', listener)
    }
    list.addListener(update)
    return () => list.removeListener(update)
  }, [query])

  return matches
}

export interface PagerProps {
  page: number
  perPage: number
  /** meta.total from the paged envelope. */
  total: number
  onPage: (page: number) => void
  onPerPage: (perPage: number) => void
  /** Override the automatic ≤576px compact mode. */
  simple?: boolean
}

export default function Pager({
  page,
  perPage,
  total,
  onPage,
  onPerPage,
  simple,
}: PagerProps) {
  const { t } = useTranslation('common')
  const isSimple = useMediaQuery(SIMPLE_QUERY)
  return (
    <Pagination
      className="kv-pager"
      current={page}
      pageSize={perPage}
      total={total}
      showSizeChanger
      pageSizeOptions={PAGE_SIZES.map(String)}
      simple={simple ?? isSimple}
      showTotal={(count, range) =>
        t('pager.showing', { from: range[0], to: range[1], total: count })
      }
      onChange={(nextPage, nextSize) => {
        if (nextSize !== perPage) {
          onPerPage(nextSize)
          onPage(1)
        } else {
          onPage(nextPage)
        }
      }}
    />
  )
}

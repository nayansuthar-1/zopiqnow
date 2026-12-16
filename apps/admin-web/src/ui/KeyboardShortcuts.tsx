import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Modal } from './primitives'

const DESTINATIONS = [
  { key: 'l', path: '/', label: 'Live orders' },
  { key: 'o', path: '/orders', label: 'All orders' },
  { key: 'm', path: '/map', label: 'Map' },
  { key: 's', path: '/support', label: 'Support' },
  { key: 'a', path: '/alerts', label: 'Alerts' },
  { key: 'r', path: '/restaurants', label: 'Restaurants' },
  { key: 'f', path: '/refunds', label: 'Refunds' },
  { key: 'c', path: '/coupons', label: 'Coupons' },
  { key: 'p', path: '/analytics', label: 'Platform' },
] as const

export function KeyboardShortcuts() {
  const navigate = useNavigate()
  const [help, setHelp] = useState(false)
  useEffect(() => {
    let goAt = 0
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return
      const target = e.target instanceof HTMLElement ? e.target : null
      if (target?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])') || document.querySelector('[role="dialog"]')) {
        goAt = 0
        return
      }
      const key = e.key.toLowerCase()
      if (goAt && Date.now() - goAt < 1000) {
        goAt = 0
        const destination = DESTINATIONS.find((d) => d.key === key)
        if (destination) {
          e.preventDefault()
          navigate(destination.path)
          return
        }
      }
      goAt = 0
      if (key === 'g') {
        e.preventDefault()
        goAt = Date.now()
      } else if (key === '?') {
        e.preventDefault()
        setHelp(true)
      } else if (key === '/') {
        e.preventDefault()
        const input = document.querySelector<HTMLInputElement>('main input[type="search"], main input[data-console-search]')
        if (input) { input.focus(); input.select() }
        else document.dispatchEvent(new Event('console:open-search'))
      } else if (key === 'j' || key === 'k') {
        // Focus a real link, so Enter retains its native navigation behaviour.
        // A row with only money/destructive buttons is deliberately ineligible.
        const rows = [...document.querySelectorAll<HTMLElement>('main table tbody tr, main .keyboard-row')]
          .filter((row) => row.querySelector('a[href]') && row.getClientRects().length > 0)
        if (!rows.length) return
        const current = rows.findIndex((row) => row.contains(document.activeElement))
        const next = current < 0 ? 0 : Math.max(0, Math.min(rows.length - 1, current + (key === 'j' ? 1 : -1)))
        e.preventDefault()
        rows[next].querySelector<HTMLAnchorElement>('a[href]')?.focus({ preventScroll: true })
        rows[next].scrollIntoView({ block: 'nearest' })
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [navigate])

  return (
    <>
      <button type="button" className="mb-3 rounded-xs text-xs text-ink-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-ink" onClick={() => setHelp(true)}>
        Keyboard shortcuts (?)
      </button>
      {help && <Modal title="Keyboard shortcuts" onClose={() => setHelp(false)} footer={
        <Button variant="secondary" onClick={() => setHelp(false)}>Close</Button>
      }>
        <dl className="space-y-2 text-sm text-ink">
          <div className="flex justify-between gap-4"><dt>Ctrl / Cmd K</dt><dd>Search the console</dd></div>
          <div className="flex justify-between gap-4"><dt>/</dt><dd>Focus page search, or open global search</dd></div>
          <div className="flex justify-between gap-4"><dt>j / k</dt><dd>Next / previous row with a link</dd></div>
          <div className="flex justify-between gap-4"><dt>Enter</dt><dd>Open the focused link</dd></div>
          <div className="flex justify-between gap-4"><dt>Esc</dt><dd>Close a dialog</dd></div>
          {DESTINATIONS.map((d) => <div className="flex justify-between gap-4" key={d.key}><dt>g then {d.key}</dt><dd>{d.label}</dd></div>)}
        </dl>
        <p className="mt-4 text-xs text-ink-muted">Single-key shortcuts pause while typing or while a dialog is open. They never approve payments or destructive actions.</p>
      </Modal>}
    </>
  )
}

// Dependency-free browser smoke for the built admin console. All Supabase
// traffic is rewritten to local fixtures; no real account or backend is used.
// Run: npm.cmd run build --prefix apps/admin-web
//      node tool/admin-browser-smoke.mjs
// Chrome is discovered on Windows, or set CHROME_BINARY on another platform.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { access, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// Node 20 exposes its built-in WebSocket under this flag. Reuse that runtime
// rather than installing a browser-driver dependency or changing the SDK pin.
if (!globalThis.WebSocket) {
  const child = spawn(process.execPath, ['--experimental-websocket', fileURLToPath(import.meta.url)], { stdio: 'inherit', windowsHide: true })
  const code = await new Promise((resolve, reject) => {
    child.once('error', reject)
    child.once('exit', resolve)
  })
  process.exit(code ?? 1)
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dist = path.join(root, 'apps/admin-web/dist')
await access(path.join(dist, 'index.html'))
await mkdir(path.join(root, 'build'), { recursive: true })
const profile = await mkdtemp(path.join(root, 'build/admin-browser-smoke-'))
const now = new Date().toISOString()
let scenario = ''
const calls = []
const resolvedAlerts = new Set()
const extraCoupons = []
let refuseNextRpc = ''
let holdNextRestaurantRead = false
let releaseRestaurantRead = null
const user = { id: '00000000-0000-4000-8000-000000000001', email: 'admin@example.test', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: now }
const coupon = { code: 'TEST', restaurant_id: null, restaurant_name: null, min_subtotal: 0, flat_off: 50, percent_off: null, max_off: null, valid_from: null, valid_until: null, is_active: true, created_at: now, max_redemptions: null, max_per_user: 1, budget: null, first_order_only: false, is_public: true, free_delivery: false, funded_by: 'platform', redeemed: 1, discount_given: 50 }
const performance = { code: 'TEST', restaurant_name: null, funded_by: 'platform', redemptions: 3, delivered: 1, open_orders: 1, stopped: 1, discount_given: 50, gmv: 250, new_customers: 1, returning_customers: 0, discount_to_gmv: 20 }
const settlement = { id: 1, restaurant_id: 'r1', restaurant_name: '=UNTRUSTED()', period_start: '2026-09-01', period_end: '2026-09-07', hold_until: '2026-09-10', order_count: 1, gross_sales: 300, vendor_funded_discount: 0, commission: 30, refunds: 0, adjustments: -20, net_payable: 250, status: 'pending', reference: null, has_bank: false, on_hold: false, paid_at: null, account_number: 'NEVER-EXPORT-THIS' }
const payout = { id: 1, partner_email: 'rider@example.test', partner_name: 'Test rider', period_start: '2026-09-01', period_end: '2026-09-07', delivery_count: 1, gross_amount: 60, cash_withheld: 10, amount: 50, status: 'pending', reference: null, has_bank: false, paid_at: null }
const refund = { id: 1, order_id: 'ZPQ-TEST', restaurant_id: 'r1', restaurant_name: 'Test kitchen', user_phone: '123', order_total: 300, payment_method: 'upi', amount: 50, status: 'requested', reason: 'Missing item', funded_by: 'platform', requested_by: 'system', approved_by: null, gateway_refund_id: null, failure_reason: null, expected_by: '2026-12-30', settlement_id: null, created_at: now, paid_at: null, gateway_backed: false }
const kitchen = { id: 'r1', name: 'Original kitchen', city: 'Sadri', is_active: true, accepting_orders: true, image_url: '', menu_item_count: 0, owner_email: 'owner@example.test', published_at: now, created_at: now }
const person = { user_id: '00000000-0000-4000-8000-000000000002', email: 'customer@example.test', phone: '123', name: 'Cache customer', role: 'customer', created_at: now, last_sign_in_at: now, is_blocked: false, blocked_until: null, total_orders: 1, delivered_orders: 1, rejected_orders: 0, cancelled_orders: 0, total_spend: 250 }
const reviews = Array.from({ length: 51 }, (_, i) => ({ order_id: `ZPQ-REVIEW-${i + 1}`, restaurant_id: 'r1', restaurant_name: kitchen.name, food_rating: 3, rider_rating: null, comment: `Fixture comment ${i + 1}`, customer_name: 'Cache customer', customer_phone: null, rider_name: null, partner_email: null, refund_status: null, order_total: 250, created_at: now }))

function fixture(fn, args) {
  switch (fn) {
    case 'is_admin': return true
    case 'admin_orders': case 'admin_support_tickets': case 'admin_daily_orders': case 'admin_top_restaurants': return []
    case 'admin_attention': return { alerts: 1, tickets: 1, refunds: 1, total: 3, items: [{ id: 'refund:1', kind: 'refund', title: 'Refund needs review', href: '/refunds?filter=open', created_at: now }] }
    case 'admin_list_coupons': return scenario === 'bulk-coupons' ? [coupon, { ...coupon, code: 'FAIL', is_active: true }] : [coupon, ...extraCoupons]
    case 'admin_set_coupon_active': (extraCoupons.find((c) => c.code === args.p_code) ?? coupon).is_active = args.p_active; return null
    case 'admin_save_coupon': extraCoupons.push({ ...coupon, code: args.p_code, flat_off: args.p_flat_off, is_active: true, redeemed: 0, discount_given: 0 }); return args.p_code
    case 'admin_delete_coupon': extraCoupons.splice(extraCoupons.findIndex((c) => c.code === args.p_code), 1); return null
    case 'admin_alerts_list': return scenario === 'bulk-alerts' ? [1, 2].filter((id) => !resolvedAlerts.has(id)).map((id) => ({ id, kind: 'rider_no_shows', subject: `rider-${id}@example.test`, title: `Rider alert ${id}`, body: 'Please review', order_id: null, created_at: now, resolved_at: null, resolved_by: null, rider_name: `Rider ${id}`, rider_phone: null, rider_active: true, no_show_count: 2 })) : []
    case 'admin_resolve_alert': resolvedAlerts.add(args.p_alert_id); return null
    case 'admin_coupon_performance': return [performance, ...extraCoupons.map((c) => ({ ...performance, code: c.code, redemptions: 0, delivered: 0, open_orders: 0, stopped: 0, discount_given: 0, gmv: 0, new_customers: 0, discount_to_gmv: null }))]
    case 'admin_list_settlements': return [settlement]
    case 'admin_list_rider_payouts': return [payout]
    case 'admin_list_refunds': return [refund]
    case 'admin_rider_cash': return [{ partner_email: 'rider@example.test', partner_name: 'Test rider', phone: '123', is_active: true, outstanding: 100, collected_total: 150, deposited_total: 50, adjusted_total: 0, collections: 2, last_collected_at: now, last_deposit_at: now, cap: 500 }]
    case 'admin_rider_cash_ledger': return [{ id: 1, kind: 'adjustment', amount: -50, order_id: null, payout_id: null, reference: 'test-ref', note: 'test note', recorded_by: 'admin@example.test', created_at: now }]
    case 'admin_all_orders': return [{ order_id: 'ZPQ-TEST', restaurant_id: 'r1', restaurant_name: 'Test kitchen', status: 'delivered', status_reason: null, placed_at: now, total: 250, payment_method: 'upi', coupon_code: 'TEST', delivery_to: 'Test address', customer_phone: '123', route_km: 1, invoice_no: 'INV-TEST', rider_name: 'Test rider', rider_phone: '123', delivery_state: 'delivered', item_count: 1, total_count: 1 }]
    case 'admin_list_restaurants': return scenario === 'list-cache' ? [kitchen] : []
    case 'admin_get_restaurant': return { restaurant: { ...kitchen, cuisines: ['Indian'], is_veg: false, promo_text: '', eta_minutes: 30, address_line: '', pincode: '', contact_phone: '', latitude: null, longitude: null }, legal: null, bank: null, hours: [], staff: [] }
    case 'admin_list_menu': return []
    case 'admin_update_restaurant': Object.assign(kitchen, args.p_profile); return null
    case 'admin_unpublish_restaurant': kitchen.is_active = false; return null
    case 'admin_list_users': return [person]
    case 'admin_get_user': return { ...person, addresses: [], restaurants: [], moderation: [] }
    case 'admin_user_orders': return []
    case 'admin_set_user_blocked': person.is_blocked = args.p_blocked; return null
    case 'admin_reviews': {
      const matched = reviews.filter((r) => (args.p_min_rating == null || r.food_rating >= args.p_min_rating) && (args.p_max_rating == null || r.food_rating <= args.p_max_rating))
      return matched.slice(args.p_offset, args.p_offset + args.p_limit).map((r) => ({ ...r, restaurant_name: kitchen.name, total_count: matched.length }))
    }
    case 'admin_review_summary': return { reviews: reviews.length, with_comment: reviews.length, rider_rated: 0, avg_food: reviews.length ? 3 : null, avg_rider: null, restaurants_rated: reviews.length ? 1 : 0, first_at: now, latest_at: now, reviewable_orders: 51 }
    case 'admin_delete_review': reviews.splice(reviews.findIndex((r) => r.order_id === args.p_order_id), 1); return 'Review removed.'
    case 'admin_platform_stats': return [{ days: args.p_days, orders_placed: args.p_days, orders_delivered: 1, orders_cancelled: 1, orders_rejected: 1, gmv: 250, commission: 25, discount_given: 50, avg_order: 250, live_orders: 1, restaurants_live: 1, riders_active: 1, riders_carrying: 1, customers_ordering: 1 }]
    case 'admin_order_insights': return { days: args.p_days, service_area_id: args.p_service_area_id, towns: [{ id: 'a', name: 'Town A' }], funnel: { placed: args.p_days, accepted: 4, picked_up: 2, delivered: 1, cancelled: 1, rejected: 1, open_orders: 1 }, reasons: [{ status: 'cancelled', reason: 'Customer changed mind', orders: 1, share: 100 }], demand: Array.from({ length: 168 }, (_, i) => ({ weekday: Math.floor(i / 24) + 1, hour: i % 24, orders: i === 0 ? 1 : 0 })) }
    case 'admin_customer_cohorts': return { weeks: args.p_weeks, current_week: '2026-12-14', weekly: [{ week: '2026-12-14', customers: 3, new_customers: 1, returning_customers: 2, partial: true }], cohorts: [{ cohort_week: '2026-12-14', customers: 1, retention: Array.from({ length: args.p_weeks }, (_, i) => ({ offset: i, customers: i === 0 ? 1 : null, percent: i === 0 ? 100 : null, partial: i === 0 })) }] }
    case 'admin_compliance': return { acceptance_count: 1, closure_count: 1, total_count: 1, acceptances: args.p_kind === 'consents' ? [{ id: user.id, user_id: user.id, version: '1.0', surface: 'customer', documents: ['terms', 'privacy-policy'], accepted_at: now }] : [], closures: args.p_kind === 'closures' ? [{ token: 'anonymous-receipt', deleted_at: now, orders_kept: 3 }] : [] }
    default: throw new Error(`No local fixture for ${fn}`)
  }
}

let origin
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, origin)
    if (url.pathname.startsWith('/rest/v1/rpc/')) {
      const fn = url.pathname.split('/').at(-1)
      const buffers = []
      for await (const buffer of req) buffers.push(buffer)
      const args = JSON.parse(Buffer.concat(buffers).toString() || '{}')
      calls.push({ fn, args })
      res.setHeader('Content-Type', 'application/json')
      if (refuseNextRpc === fn) {
        refuseNextRpc = ''
        res.statusCode = 400
        return res.end(JSON.stringify({ message: 'Fixture refused this change' }))
      }
      if (scenario === 'insights-error' && fn === 'admin_order_insights') {
        res.statusCode = 500
        return res.end(JSON.stringify({ message: 'Fixture diagnostic outage' }))
      }
      if ((scenario === 'bulk-coupons' && fn === 'admin_set_coupon_active' && args.p_code === 'FAIL') ||
          (scenario === 'bulk-alerts' && fn === 'admin_resolve_alert' && args.p_alert_id === 2)) {
        res.statusCode = 400
        return res.end(JSON.stringify({ message: 'Fixture row refusal' }))
      }
      const body = JSON.stringify(fixture(fn, args))
      if (holdNextRestaurantRead && fn === 'admin_list_restaurants') {
        holdNextRestaurantRead = false
        await new Promise((resolve) => { releaseRestaurantRead = resolve })
        releaseRestaurantRead = null
      }
      if (scenario === 'slow-seven' && args.p_days === 7) await new Promise((r) => setTimeout(r, 500))
      if (scenario === 'slow-report' && fn === 'admin_coupon_performance') await new Promise((r) => setTimeout(r, 500))
      return res.end(body)
    }
    if (url.pathname === '/auth/v1/user') {
      res.setHeader('Content-Type', 'application/json')
      return res.end(JSON.stringify(user))
    }
    const requested = path.resolve(dist, '.' + decodeURIComponent(url.pathname))
    if (requested !== dist && !requested.startsWith(dist + path.sep)) throw new Error('Invalid asset path')
    const file = path.extname(requested) ? requested : path.join(dist, 'index.html')
    let content = await readFile(file)
    const ext = path.extname(file)
    res.setHeader('Content-Type', ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.ttf': 'font/ttf', '.png': 'image/png' })[ext] ?? 'application/octet-stream')
    if (ext === '.js') content = Buffer.from(content.toString().replace(/https:\/\/[a-z0-9]+\.supabase\.co/g, origin))
    res.end(content)
  } catch (e) {
    res.statusCode = 500
    res.end(e.message)
  }
})
server.on('upgrade', (_req, socket) => socket.destroy()) // Deliberately test the realtime fallback.
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
origin = `http://127.0.0.1:${server.address().port}`

const chrome = process.env.CHROME_BINARY ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
await access(chrome)
const browser = spawn(chrome, ['--headless=new', '--no-sandbox', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', 'about:blank'], { windowsHide: true, stdio: 'ignore' })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let socket
try {
  let port
  for (let i = 0; i < 100; i++) {
    try { port = (await readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]; break } catch { await sleep(100) }
  }
  assert.ok(port, 'Chrome did not open its local debugging port')
  const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json()
  socket = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { socket.addEventListener('open', resolve, { once: true }); socket.addEventListener('error', reject, { once: true }) })
  let serial = 0
  const pending = new Map()
  const runtimeErrors = []
  const consoleMessages = []
  socket.addEventListener('message', ({ data }) => {
    const msg = JSON.parse(data)
    if (msg.id) {
      const p = pending.get(msg.id)
      if (p) { pending.delete(msg.id); clearTimeout(p.timeout); msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result) }
    } else if (msg.method === 'Runtime.exceptionThrown') runtimeErrors.push(msg.params.exceptionDetails.text)
    else if (msg.method === 'Runtime.consoleAPICalled') consoleMessages.push(msg.params.args.map(a => a.value ?? a.description).join(' '))
  })
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++serial
    const timeout = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)) }, 10_000)
    pending.set(id, { resolve, reject, timeout })
    socket.send(JSON.stringify({ id, method, params }))
  })
  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text)
    return result.result.value
  }
  const waitFor = async (expression) => {
    for (let i = 0; i < 100; i++) { if (await evaluate(expression)) return; await sleep(50) }
    throw new Error(`Browser assertion timed out: ${expression}\n${await evaluate('document.body.innerText')}\n${runtimeErrors.join('; ')}\nStorage keys: ${await evaluate('JSON.stringify(Object.keys(localStorage))')}\nConsole: ${consoleMessages.join('; ')}\nRPCs: ${calls.map((c) => c.fn).join(', ')}`)
  }
  const click = async (text, selector = 'button') => evaluate(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(selector)})].find(e => e.textContent.trim() === ${JSON.stringify(text)}); if (!e) throw new Error('Missing control: ' + ${JSON.stringify(text)}); e.click(); })()`)
  const fill = async (label, value) => evaluate(`(() => {
    const label = [...document.querySelectorAll('label')].find(e => e.textContent.trim() === ${JSON.stringify(label)});
    const input = label && document.getElementById(label.htmlFor);
    if (!(input instanceof HTMLInputElement)) throw new Error('Missing input: ' + ${JSON.stringify(label)});
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(value)});
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  })()`)
  const press = async (key) => {
    const code = key === 'Enter' ? 13 : key === 'Escape' ? 27 : undefined
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key, windowsVirtualKeyCode: code, text: key.length === 1 ? key : key === 'Enter' ? '\r' : undefined })
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key, windowsVirtualKeyCode: code })
  }
  const go = async (route) => { await send('Page.navigate', { url: origin + route }); await waitFor(`!!document.querySelector('main h1')`) }
  await send('Runtime.enable')
  await send('Page.enable')
  const expires = Math.floor(Date.now() / 1000) + 3600
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
  const session = { access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, exp: expires, role: 'authenticated', aud: 'authenticated' })}.fixture`, refresh_token: 'local-fixture-only', expires_at: expires, expires_in: 3600, token_type: 'bearer', user }
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('sb-127-auth-token', ${JSON.stringify(JSON.stringify(session))}); window.__csv = []; const create = URL.createObjectURL.bind(URL); URL.createObjectURL = blob => { blob.text().then(text => window.__csv.push(text)); return create(blob); };` })
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })

  await go('/coupons')
  await waitFor(`document.body.textContent.includes('Campaign performance') && document.body.textContent.includes('20%')`)
  await click('Attention', 'span').catch(() => evaluate(`document.querySelector('button[aria-label^="Needs attention"]').click()`))
  await waitFor(`!!document.querySelector('[role="dialog"]')`)
  assert.ok(await evaluate(`document.querySelector('[role="dialog"]').textContent.includes('Refunds (1)')`))
  await click('Close')
  assert.equal(await evaluate(`document.querySelector('[role="dialog"]')`), null)
  await click('Export CSV (1 shown)')
  await waitFor(`window.__csv.length === 1`)
  assert.ok((await evaluate('window.__csv[0]')).includes('"Spend / GMV (%)"'))
  console.log('PASS coupons, attention dialog, and campaign CSV')

  for (const [route, title] of [['/settlements', 'Restaurant settlements'], ['/payouts', 'Rider payouts'], ['/refunds', 'Refunds'], ['/orders', 'All orders'], ['/cash', 'Rider cash']]) {
    await go(route)
    await waitFor(`document.querySelector('h1')?.textContent === ${JSON.stringify(title)} && [...document.querySelectorAll('button')].some(b => b.textContent.includes('Export CSV (1 shown)') && !b.disabled)`)
    await click('Export CSV (1 shown)')
    await waitFor('window.__csv.length === 1')
    const csv = await evaluate('window.__csv[0]')
    assert.ok(!csv.includes('NEVER-EXPORT-THIS'))
    if (route === '/settlements') { assert.ok(csv.includes('"\'=UNTRUSTED()"')); assert.ok(csv.includes('"-20"')) }
    console.log(`PASS ${route} visible-row export`)
  }

  await go('/analytics')
  await waitFor(`document.querySelectorAll('progress').length === 4`)
  await waitFor(`!!document.querySelector('table[aria-label="Customer cohort return rates"]')`)
  await click('4 weeks')
  await waitFor(`document.querySelector('table[aria-label="Customer cohort return rates"] thead tr')?.children.length === 6`)
  assert.ok(await evaluate(`location.search.includes('weeks=4')`))
  assert.equal(await evaluate(`document.querySelector('table[aria-label="Placed orders by weekday and hour in IST"]')?.querySelectorAll('tbody td').length`), 168)
  scenario = 'slow-seven'
  await click('Last 7 days')
  await sleep(50)
  await click('Last 90 days')
  await waitFor(`document.querySelector('progress')?.max === 90`)
  await sleep(600)
  assert.equal(await evaluate(`document.querySelector('progress')?.max`), 90, 'stale range response replaced chosen range')
  scenario = 'insights-error'
  await click('Refresh diagnostics')
  await waitFor(`document.body.textContent.includes('Fixture diagnostic outage')`)
  scenario = ''
  await click('Refresh diagnostics')
  await waitFor(`document.querySelectorAll('progress').length === 4`)
  await writeFile(path.join(profile, 'analytics.png'), Buffer.from((await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true })).data, 'base64'))
  console.log('PASS diagnostics grid, range race, error and retry')

  await go('/settings/compliance')
  await waitFor(`document.body.textContent.includes('privacy-policy')`)
  await click('Completed closures')
  await waitFor(`document.body.textContent.includes('anonymous-receipt')`)
  assert.ok(await evaluate(`location.search.includes('kind=closures')`))
  assert.equal(runtimeErrors.length, 0, runtimeErrors.join('\n'))
  assert.ok(calls.some((c) => c.fn === 'admin_attention'))
  console.log('PASS compliance records and closure URL state; no uncaught browser exceptions')

  await go('/orders')
  await waitFor(`!!document.querySelector('main tbody a')`)
  await press('/')
  assert.equal(await evaluate('document.activeElement.type'), 'search')
  await press('g'); await press('s')
  assert.equal(await evaluate('location.pathname'), '/orders', 'typing triggered a navigation shortcut')
  await evaluate('document.activeElement.blur()')
  await press('j')
  assert.ok((await evaluate('document.activeElement.href')).endsWith('/orders/ZPQ-TEST'))
  await press('?')
  await waitFor(`!!document.querySelector('[role="dialog"]')`)
  await press('g'); await press('s')
  assert.equal(await evaluate('location.pathname'), '/orders', 'shortcut escaped a modal')
  await press('Escape')
  await waitFor(`!document.querySelector('[role="dialog"]')`)
  await evaluate('document.activeElement.blur()')
  await press('g'); await press('p')
  await waitFor(`location.pathname === '/analytics' && !!document.querySelector('progress')`)
  await press('/') // No page search here: opens the command palette.
  await waitFor(`!!document.querySelector('[role="dialog"] input')`)
  await press('Escape')
  await waitFor(`!document.querySelector('[role="dialog"]')`)
  console.log('PASS search focus, row navigation, help, modal/input guards, go-to chords and global-search fallback')

  const beforeReports = calls.filter((c) => c.fn === 'admin_coupon_performance').length
  await click('Coupons', 'a')
  await waitFor(`!!document.querySelector('table[aria-label="Coupon campaign performance"]')`)
  await click('Platform', 'a')
  await waitFor(`!!document.querySelector('progress')`)
  await click('Coupons', 'a')
  await waitFor(`!!document.querySelector('table[aria-label="Coupon campaign performance"]')`)
  assert.equal(calls.filter((c) => c.fn === 'admin_coupon_performance').length, beforeReports + 1, 'fresh report was refetched on navigation')
  scenario = 'slow-report'
  await click('Refresh performance')
  await click('Refresh performance')
  assert.ok(await evaluate(`!!document.querySelector('table[aria-label="Coupon campaign performance"]')`), 'refresh blanked the cached table')
  await sleep(600)
  assert.equal(calls.filter((c) => c.fn === 'admin_coupon_performance').length, beforeReports + 2, 'duplicate in-flight report requests were not shared')
  scenario = ''
  await click('Platform', 'a')
  await waitFor(`!!document.querySelector('progress')`)
  console.log('PASS report cache on navigation, shared in-flight refresh and retained results while refreshing')

  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
  await waitFor(`document.documentElement.scrollWidth <= window.innerWidth`)
  await writeFile(path.join(profile, 'analytics-mobile.png'), Buffer.from((await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true })).data, 'base64'))
  assert.equal(runtimeErrors.length, 0, runtimeErrors.join('\n'))
  console.log('PASS narrow-screen diagnostics: tables scroll inside the page')

  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })
  scenario = 'bulk-coupons'
  await go('/coupons')
  await waitFor(`!!document.querySelector('input[aria-label="Select FAIL"]')`)
  await click('Select all live codes')
  await click('Switch off selected (2)')
  await waitFor(`!!document.querySelector('[role="dialog"]')`)
  assert.equal(calls.filter((c) => c.fn === 'admin_set_coupon_active').length, 0, 'action ran before confirmation')
  await click('Switch off codes')
  await waitFor(`document.body.textContent.includes('Codes switched off: 1. Failed: 1.')`)
  assert.equal(await evaluate(`document.querySelector('input[aria-label="Select FAIL"]').checked`), true)
  assert.equal(await evaluate(`document.querySelector('input[aria-label="Select TEST"]').checked`), false)
  assert.equal(calls.filter((c) => c.fn === 'admin_set_coupon_active' && c.args.p_code === 'TEST').length, 1)
  assert.equal(calls.filter((c) => c.fn === 'admin_set_coupon_active' && c.args.p_code === 'FAIL').length, 1)
  scenario = 'bulk-alerts'
  await go('/alerts')
  await waitFor(`!!document.querySelector('input[aria-label="Select alert 2"]')`)
  await click('Select no-show alerts')
  await click('Clear selected (2)')
  await click('Clear alerts')
  await waitFor(`document.body.textContent.includes('Alerts cleared: 1. Failed: 1.')`)
  assert.equal(await evaluate(`document.querySelector('input[aria-label="Select alert 2"]').checked`), true)
  assert.equal(calls.filter((c) => c.fn === 'admin_resolve_alert').length, 2)
  assert.equal(calls.filter((c) => c.fn === 'admin_set_rider_active').length, 0)
  assert.equal(runtimeErrors.length, 0, runtimeErrors.join('\n'))
  console.log('PASS bulk coupon/alert confirmations, one RPC per row, partial refusals retained, no rider suspension')

  scenario = 'list-cache'
  coupon.is_active = true
  const count = (fn) => calls.filter((c) => c.fn === fn).length
  await go('/restaurants')
  await waitFor(`document.querySelector('table[aria-label="Restaurants"]')?.textContent.includes('Original kitchen')`)
  const initialRestaurants = count('admin_list_restaurants')
  await click('Reviews', 'a')
  await waitFor(`!!document.querySelector('table[aria-label="Reviews"]')`)
  await click('Restaurants', 'a')
  await waitFor(`!!document.querySelector('table[aria-label="Restaurants"]')`)
  assert.equal(count('admin_list_restaurants'), initialRestaurants, 'review dropdown and roster did not share the same cached read')

  holdNextRestaurantRead = true
  await click('Refresh')
  for (let i = 0; i < 100 && !releaseRestaurantRead; i++) await sleep(10)
  assert.ok(releaseRestaurantRead, 'the pre-edit restaurant read was not held')
  await click('Original kitchen', 'main a')
  await waitFor(`!![...document.querySelectorAll('label')].find(e => e.textContent === 'Restaurant name')`)
  await fill('Restaurant name', 'Updated kitchen')
  await click('Save and continue')
  await waitFor(`document.querySelector('main h1')?.textContent === 'Updated kitchen'`)
  await click('Restaurants', 'a')
  await waitFor(`document.querySelector('table[aria-label="Restaurants"]')?.textContent.includes('Updated kitchen')`)
  releaseRestaurantRead()
  await sleep(100)
  assert.ok(await evaluate(`!document.querySelector('table[aria-label="Restaurants"]').textContent.includes('Original kitchen')`), 'a pre-edit read overwrote the saved name')
  const beforeDelist = count('admin_list_restaurants')
  await click('Delist')
  await click('Delist', '[role="dialog"] button')
  await waitFor(`document.querySelector('table[aria-label="Restaurants"]')?.textContent.includes('Delisted')`)
  assert.equal(count('admin_list_restaurants'), beforeDelist + 1, 'delisting did not refresh the roster exactly once')
  console.log('PASS shared restaurant reads, wizard mutation invalidation, obsolete-read protection and delisting')

  await click('Coupons', 'a')
  await waitFor(`!!document.querySelector('input[aria-label="Select TEST"]:not(:disabled)')`)
  const beforeRefusal = count('admin_list_coupons')
  const performanceBeforeRefusal = count('admin_coupon_performance')
  refuseNextRpc = 'admin_set_coupon_active'
  await click('Switch off')
  await waitFor(`document.body.textContent.includes('Fixture refused this change')`)
  assert.equal(count('admin_list_coupons'), beforeRefusal, 'a refused write invalidated the code list')
  assert.equal(count('admin_coupon_performance'), performanceBeforeRefusal, 'a refused write invalidated the report')
  await click('Switch off')
  await waitFor(`document.querySelector('table[aria-label="Coupons"]')?.textContent.includes('Switch on')`)
  assert.equal(count('admin_list_coupons'), beforeRefusal + 1)
  await click('New coupon')
  await fill('Code', 'CACHE25')
  await fill('Amount off (₹)', '25')
  await click('Save', '[role="dialog"] button')
  await waitFor(`!!document.querySelector('input[aria-label="Select CACHE25"]')`)
  await waitFor(`document.querySelector('table[aria-label="Coupon campaign performance"]')?.textContent.includes('CACHE25')`)
  await evaluate(`document.querySelector('input[aria-label="Select CACHE25"]').closest('tr').querySelectorAll('button').forEach(b => { if (b.textContent.trim() === 'Delete') b.click(); })`)
  await click('Delete', '[role="dialog"] button')
  await waitFor(`!document.querySelector('input[aria-label="Select CACHE25"]') && !document.querySelector('table[aria-label="Coupon campaign performance"]')?.textContent.includes('CACHE25')`)
  console.log('PASS successful coupon writes refresh codes and reports; refused writes leave both caches intact')

  await click('People', 'a')
  await waitFor(`!!document.querySelector('table[aria-label="People"]')`)
  const initialPeople = count('admin_list_users')
  await click('Restaurants', 'a')
  await waitFor(`!!document.querySelector('table[aria-label="Restaurants"]')`)
  await click('People', 'a')
  await waitFor(`!!document.querySelector('table[aria-label="People"]')`)
  assert.equal(count('admin_list_users'), initialPeople, 'fresh People list was refetched on navigation')
  await click('Open')
  await waitFor(`!!document.querySelector('[role="dialog"]')`)
  await click('Block this person', '[role="dialog"] button')
  await fill('Reason', 'Fixture moderation decision')
  await click('Block', '[role="dialog"] button')
  await waitFor(`document.querySelector('table[aria-label="People"]')?.textContent.includes('Blocked')`)
  assert.equal(count('admin_list_users'), initialPeople + 1)
  const detailsBefore = count('admin_get_user')
  await click('Open')
  await waitFor(`document.querySelector('[role="dialog"]')?.textContent.includes('Unblock')`)
  assert.equal(count('admin_get_user'), detailsBefore + 1, 'private detail sheets were cached')
  await press('Escape')
  console.log('PASS cached People navigation, moderation invalidation and uncached private detail sheets')

  await click('Reviews', 'a')
  await waitFor(`document.querySelector('table[aria-label="Reviews"] tbody')?.children.length === 50`)
  await click('Next')
  await waitFor(`document.querySelector('table[aria-label="Reviews"] tbody')?.children.length === 1`)
  const summariesBefore = count('admin_review_summary')
  await click('Remove')
  await fill('Why', 'Fixture moderation decision')
  await click('Remove it', '[role="dialog"] button')
  await waitFor(`!location.search.includes('page=2') && document.querySelector('table[aria-label="Reviews"] tbody')?.children.length === 50`)
  await waitFor(`[...document.querySelectorAll('main p')].find(p => p.textContent === 'Reviews')?.parentElement.querySelector('p.tabular-nums')?.textContent === '50'`)
  assert.equal(count('admin_review_summary'), summariesBefore + 1, 'review summary was not invalidated exactly once')
  console.log('PASS review deletion invalidates filtered pages and summary, then returns from an empty last page')

  refuseNextRpc = 'admin_list_users'
  await go('/users')
  await waitFor(`document.body.textContent.includes('People could not be loaded')`)
  await click('Retry people')
  await waitFor(`!!document.querySelector('table[aria-label="People"]')`)
  assert.equal(runtimeErrors.length, 0, runtimeErrors.join('\n'))
  console.log('PASS initial cached-list error and retry; no uncaught browser exceptions')
  console.log(`Screenshots and isolated browser profile: ${path.relative(root, profile)}`)
} finally {
  releaseRestaurantRead?.()
  socket?.close()
  browser.kill()
  await new Promise((resolve) => server.close(resolve))
  server.closeAllConnections()
}

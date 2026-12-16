import type { QueryKey } from './queryClient'

const restaurants = [['restaurants']] as const
const peopleAndRestaurants = [['restaurants'], ['users']] as const
const restaurantDetails = [
  ['restaurants'], ['reviews'], ['coupon-performance'], ['platform'], ['order-insights'],
] as const
const orderHistory = [
  ['users'], ['reviews'], ['review-summary'], ['platform'], ['order-insights'],
  ['coupon-performance'], ['customer-cohorts'],
] as const
const coupons = [['coupons'], ['coupon-performance']] as const

// Explicit dependencies of cached READS. Merely calling an RPC never makes
// its result cacheable, and failed mutations never reach this notifier.
const dependencies: Record<string, readonly QueryKey[]> = {
  admin_create_restaurant: restaurantDetails,
  admin_update_restaurant: restaurantDetails,
  admin_publish_restaurant: restaurantDetails,
  admin_unpublish_restaurant: restaurantDetails,
  admin_delete_restaurant: [...restaurantDetails, ['users']],
  admin_add_staff: peopleAndRestaurants,
  admin_set_staff_role: peopleAndRestaurants,
  admin_remove_staff: peopleAndRestaurants,
  admin_upsert_menu_item: restaurants,
  admin_delete_menu_item: restaurants,
  admin_delete_category: restaurants,
  admin_delete_menu: restaurants,
  admin_save_coupon: coupons,
  admin_set_coupon_active: coupons,
  admin_delete_coupon: coupons,
  admin_set_user_blocked: [['users']],
  admin_add_rider: [['users']],
  admin_update_rider: [['users']],
  admin_add_admin: [['users']],
  admin_remove_admin: [['users']],
  admin_delete_review: [['reviews'], ['review-summary'], ['platform']],
  admin_delete_order: orderHistory,
  admin_cancel_order: orderHistory,
  admin_issue_refund: [['reviews']],
  admin_approve_refund: [['reviews']],
  admin_decline_refund: [['reviews']],
  admin_mark_refund_paid: [['reviews']],
  admin_push_refund: [['reviews']],
}

class QueryChange extends Event {
  readonly prefixes: readonly QueryKey[]
  constructor(prefixes: readonly QueryKey[]) {
    super('change')
    this.prefixes = prefixes
  }
}

const changes = new EventTarget()

export function onQueryChange(listener: (prefixes: readonly QueryKey[]) => void): () => void {
  const handle = (event: Event) => listener((event as QueryChange).prefixes)
  changes.addEventListener('change', handle)
  return () => changes.removeEventListener('change', handle)
}

export function rpcChanged(fn: string) {
  const prefixes = dependencies[fn]
  if (prefixes) changes.dispatchEvent(new QueryChange(prefixes))
}

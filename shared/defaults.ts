import type { Category } from './types.ts'

/** The categories every new account starts with. All can be renamed or removed. */
export const DEFAULT_CATEGORIES: Pick<Category, 'name' | 'icon' | 'color'>[] = [
  { name: 'Rent & home', icon: 'home', color: 'clay' },
  { name: 'Power & internet', icon: 'zap', color: 'sky' },
  { name: 'Groceries', icon: 'basket', color: 'leaf' },
  { name: 'Eating out', icon: 'food', color: 'coral' },
  { name: 'Transport', icon: 'bus', color: 'blue' },
  { name: 'Subscriptions', icon: 'tv', color: 'lavender' },
  { name: 'Health', icon: 'heart', color: 'rose' },
  { name: 'Shopping', icon: 'bag', color: 'apricot' },
  { name: 'Fun', icon: 'ticket', color: 'teal' },
  { name: 'Savings', icon: 'piggy', color: 'sage' },
  { name: 'Other', icon: 'dots', color: 'stone' },
]

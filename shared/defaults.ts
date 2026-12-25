import type { Category } from './types.ts'

/** The categories every new account starts with. All can be renamed or removed. */
export const DEFAULT_CATEGORIES: Pick<Category, 'name' | 'icon' | 'color'>[] = [
  { name: 'Rent & home', icon: 'home', color: 'blue' },
  { name: 'Power & internet', icon: 'zap', color: 'sky' },
  { name: 'Groceries', icon: 'basket', color: 'green' },
  { name: 'Eating out', icon: 'food', color: 'pink' },
  { name: 'Transport', icon: 'bus', color: 'violet' },
  { name: 'Subscriptions', icon: 'tv', color: 'indigo' },
  { name: 'Health', icon: 'heart', color: 'coral' },
  { name: 'Shopping', icon: 'bag', color: 'orange' },
  { name: 'Fun', icon: 'ticket', color: 'teal' },
  { name: 'Savings', icon: 'piggy', color: 'mint' },
  { name: 'Other', icon: 'dots', color: 'grey' },
]

import type { Category } from './types.ts'

/** The categories every new account starts with. All can be renamed or removed. */
export const DEFAULT_CATEGORIES: Pick<Category, 'name' | 'icon' | 'color' | 'saving'>[] = [
  { name: 'Rent & home', icon: 'home', color: 'blue', saving: false },
  { name: 'Power & internet', icon: 'zap', color: 'sky', saving: false },
  { name: 'Groceries', icon: 'basket', color: 'green', saving: false },
  { name: 'Eating out', icon: 'food', color: 'pink', saving: false },
  { name: 'Transport', icon: 'bus', color: 'violet', saving: false },
  { name: 'Apps & streaming', icon: 'tv', color: 'indigo', saving: false },
  { name: 'Health', icon: 'heart', color: 'coral', saving: false },
  { name: 'Shopping', icon: 'bag', color: 'orange', saving: false },
  { name: 'Fun', icon: 'ticket', color: 'teal', saving: false },
  { name: 'Savings', icon: 'piggy', color: 'mint', saving: true },
  { name: 'Other', icon: 'dots', color: 'grey', saving: false },
]

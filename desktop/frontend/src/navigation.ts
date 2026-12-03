import type { Account } from './usage'

export type Page = { kind: 'current' | 'overview' | 'settings' | 'find' | 'weekly' } | { kind: 'account'; id: string }

export function activeAccountFirst(accounts: Account[]) {
  const index = accounts.findIndex((account) => account.active)
  if (index <= 0) return accounts
  return [accounts[index], ...accounts.slice(0, index), ...accounts.slice(index + 1)]
}

export function accountForPage(accounts: Account[], page: Page) {
  if (page.kind !== 'current' && page.kind !== 'account') return undefined
  const active = accounts.find((account) => account.active)
  if (page.kind === 'account') return accounts.find((account) => account.id === page.id) ?? active
  return active
}

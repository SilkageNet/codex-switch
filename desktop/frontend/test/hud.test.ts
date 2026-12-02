import assert from 'node:assert/strict'
import { test } from 'node:test'
import { accountForPage } from '../src/navigation.ts'

test('opening follows the current login, including a login beyond the first three accounts', () => {
  const accounts = Array.from({ length: 9 }, (_, i) => ({ id: String(i), alias: String(i), active: i === 7 }))
  const current = { kind: 'current' } as const
  assert.equal(accountForPage(accounts, current)?.id, '7')
  assert.equal(accountForPage(accounts, { kind: 'account', id: '1' })?.id, '1')
  assert.equal(accountForPage(accounts, current)?.id, '7')
  const switched = accounts.map((account) => ({ ...account, active: account.id === '8' }))
  assert.equal(accountForPage(switched, current)?.id, '8')
  assert.equal(accountForPage(accounts, { kind: 'overview' }), undefined)
  assert.equal(accountForPage(accounts.map((account) => ({ ...account, active: false })), current), undefined)
})

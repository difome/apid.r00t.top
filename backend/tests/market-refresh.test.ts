import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createMarketRefresh, type ParserSyncStatus } from '@/modules/rates/market-refresh'

test('refresh requests join an active sync and reuse the completed snapshot during cooldown', async () => {
    const currency = Promise.withResolvers<ParserSyncStatus>()
    let currencyCalls = 0
    let commodityCalls = 0
    const refresh = createMarketRefresh(
        () => { currencyCalls++; return currency.promise },
        async () => { commodityCalls++; return 'success' },
        () => assert.fail('No error was expected'),
        15,
    )

    assert.deepEqual(await Promise.all([refresh(), refresh()]), [
        { status: 'running' },
        { status: 'running' },
    ])
    const result = refresh()
    currency.resolve('success')
    assert.deepEqual(await result, { status: 'completed', currency: 'success', commodities: 'success' })

    const cooldown = await refresh()
    assert.equal(cooldown.status, 'cooldown')
    assert.equal(currencyCalls, 1)
    assert.equal(commodityCalls, 1)
})

test('provider errors are tracked without hiding the other provider result', async () => {
    const errors: unknown[] = []
    const refresh = createMarketRefresh(
        async () => { throw new Error('Currency provider error') },
        async () => 'warning',
        (source, error) => errors.push([source, error]),
    )

    assert.deepEqual(await refresh(), { status: 'partial', currency: 'error', commodities: 'warning' })
    assert.equal(errors.length, 1)
})

test('both failed parsers return failed rather than claiming fresh data', async () => {
    const refresh = createMarketRefresh(async () => 'error', async () => 'error', () => {})
    assert.deepEqual(await refresh(), { status: 'failed', currency: 'error', commodities: 'error' })
})

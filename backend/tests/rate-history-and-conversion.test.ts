import assert from 'node:assert/strict'
import { test } from 'node:test'
import { z } from 'zod'
import { divideQuotes, invertQuote, quoteChange } from '@/modules/currency/rate-math'
import { dailyHistory, historyDateFields, historyDateRange, validHistoryDateRange } from '@/modules/rates/history-range'

test('reciprocal and cross changes use current and previous rates in the displayed direction', () => {
    const quote = { current: 110, previous: 100 }
    const inverse = quoteChange(invertQuote(quote))
    assert.equal(inverse.percent, -9.09)
    assert.equal(inverse.diff, -0.00090909)
    assert.equal(inverse.direction, 'down')

    const cross = divideQuotes(quote, { current: 50, previous: 40 })
    assert.deepEqual(cross, { current: 2.2, previous: 2.5 })
    assert.deepEqual(quoteChange(cross), { diff: -0.3, percent: -12, direction: 'down' })
})

test('history periods require both valid dates and use inclusive UTC boundaries', () => {
    const query = z.object(historyDateFields).refine(validHistoryDateRange)
    assert.equal(query.safeParse({ startDate: '2026-11-01' }).success, false)
    assert.equal(query.safeParse({ startDate: '2026-11-03', endDate: '2026-11-01' }).success, false)
    assert.equal(query.safeParse({ startDate: '2026-02-30', endDate: '2026-03-02' }).success, false)
    const range = historyDateRange('2026-11-01', '2026-11-03')
    assert.equal(range?.start.toISOString(), '2026-11-01T00:00:00.000Z')
    assert.equal(range?.end.toISOString(), '2026-11-03T23:59:59.999Z')
    const days = dailyHistory([
        { createdAt: new Date('2026-11-01T01:00:00Z'), price: 100 },
        { createdAt: new Date('2026-11-01T23:30:00Z'), price: 110 },
        { createdAt: new Date('2026-11-03T23:30:00Z'), price: 120 },
    ])
    assert.deepEqual(days.map(point => point.price), [110, 120])
})

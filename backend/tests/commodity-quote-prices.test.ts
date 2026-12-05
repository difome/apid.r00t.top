import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Prisma } from '../src/generated/prisma/client'
import { serializeQuotePrices, storedQuotePrices } from '../src/modules/commodities/quote-prices'

test('wheat keeps the raw cents separate from the stored USD prices', () => {
    const stored = storedQuotePrices('W_1', 'metalcharts', '556.1234')
    assert.equal(stored.usdPerQuoteUnit, '5.56123400')
    assert.equal(stored.usdPerKg, '0.20434037')
    assert.equal(stored.usdPerTonne, '204.34037136')
    const payload = serializeQuotePrices('W_1', {
        usdPerQuoteUnit: new Prisma.Decimal(stored.usdPerQuoteUnit!),
        usdPerKg: new Prisma.Decimal(stored.usdPerKg!),
        usdPerTonne: new Prisma.Decimal(stored.usdPerTonne!),
    })
    assert.equal(payload.displayPrice?.unit, 'kg')
    assert.deepEqual(payload.prices.map(price => price.unit), ['kg', 't', 'bushel'])
})

test('oil keeps its barrel price and does not advertise mass prices', () => {
    const stored = storedQuotePrices('CL1', 'metalcharts', '83.0948')
    assert.equal(stored.usdPerKg, null)
    const payload = serializeQuotePrices('CL1', {
        usdPerQuoteUnit: new Prisma.Decimal(stored.usdPerQuoteUnit!),
    })
    assert.deepEqual(payload.prices, [{ amount: '83.0948', currency: 'USD', unit: 'bbl' }])
    assert.deepEqual(payload.displayPrice, payload.prices[0])
})

test('unverified units are kept empty', () => {
    assert.deepEqual(storedQuotePrices('RS1', 'metalcharts', '771.641'), {})
    assert.deepEqual(storedQuotePrices('CHE', 'metalcharts', '650.7', new Date('2024-03-19')), { dataIssue: 'WRONG_INSTRUMENT' })
    assert.deepEqual(storedQuotePrices('CT1', 'metalcharts', '0.002'), { dataIssue: 'INVALID_PRICE' })
    assert.deepEqual(serializeQuotePrices('RS1', null), { displayPrice: null, prices: [] })
})

test('canola is converted with a CAD rate and newer lithium is already USD', () => {
    const fx = (currency: 'CAD' | 'CNY') => currency === 'CAD' ? '0.7' : '0.15'
    assert.equal(storedQuotePrices('RS1', 'metalcharts', '771.641', new Date('2026-12-05'), fx).usdPerTonne, '540.14870000')
    assert.equal(storedQuotePrices('LC', 'metalcharts', '119000', new Date('2026-09-28T16:30:00Z'), fx).usdPerTonne, '17850.00000000')
    assert.equal(storedQuotePrices('LC', 'metalcharts', '13070.29', new Date('2026-12-05'), fx).usdPerTonne, '13070.29000000')
    assert.deepEqual(storedQuotePrices('LC', 'metalcharts', '139.50', new Date('2014-12-17'), fx), { dataIssue: 'WRONG_INSTRUMENT' })
})

test('old rice daily values were cents per hundredweight', () => {
    assert.equal(storedQuotePrices('RR1', 'metalcharts', '2206.5', new Date('2020-06-04')).usdPerQuoteUnit, '22.06500000')
    assert.equal(storedQuotePrices('RR1', 'metalcharts', '18.8398', new Date('2026-12-05')).usdPerQuoteUnit, '18.83980000')
    assert.deepEqual(storedQuotePrices('RR1', 'metalcharts', '0.009', new Date('2026-12-03')), { dataIssue: 'INVALID_PRICE' })
})

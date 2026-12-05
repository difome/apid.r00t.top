import assert from 'node:assert/strict'
import { test } from 'node:test'
import Fastify from 'fastify'
import { CurrencyService } from '@/modules/currency/currency.service'
import { CommodityService } from '@/modules/commodities/commodity.service'
import { CurrencyParserService } from '@/modules/currency/currency-parser.service'
import { CommodityParserService } from '@/modules/commodities/commodity-parser.service'
import { marketRatesRouter } from '@/modules/rates/rates.router'
import zodPlugin from '@/plugins/zod'

const stats24h = { diff: 1, percent: 1.5, direction: 'up' }
const currencyDate = new Date('2026-12-05T11:00:00Z')
const commodityDate = new Date('2026-12-05T11:30:00Z')

function currency(key: string, type: string, baseCurrency: string) {
    return {
        key, type, baseCurrency, targetCurrency: baseCurrency === 'USD' ? 'UAH' : 'USD',
        name: baseCurrency, symbol: '$', emoji: '$',
        latestRate: { price: 45, createdAt: currencyDate }, stats24h,
    }
}

function commodity(symbol: string, category: string) {
    return {
        symbol, category, name: symbol, nameRu: null, nameUa: null, unit: 't', quoteDenomination: 'USD',
        latestRate: { price: 500, createdAt: commodityDate, usdPerQuoteUnit: 500, usdPerTonne: 500, usdPerKg: 0.5 },
        stats24h,
    }
}

test('the aggregate rates route preserves legacy fields and groups one snapshot per service', async t => {
    const app = Fastify()
    t.after(() => app.close())

    const currencyService = new CurrencyService()
    const commodityService = new CommodityService()
    const currencies = [
        currency('usd_to_uah', 'fiat', 'USD'),
        currency('btc_to_usd', 'crypto', 'BTC'),
        currency('xau_to_usd', 'fiat', 'XAU'),
    ] as unknown as Awaited<ReturnType<CurrencyService['getAllCurrencies']>>
    const commodities = [
        commodity('XAU', 'metals_precious'),
        commodity('W_1', 'commodities'),
    ] as unknown as Awaited<ReturnType<CommodityService['getAllCommodities']>>

    const getCurrencies = t.mock.method(currencyService, 'getAllCurrencies', async () => currencies)
    const getCommodities = t.mock.method(commodityService, 'getAllCommodities', async () => commodities)
    app.decorate('currencyService', currencyService)
    app.decorate('commodityService', commodityService)
    const parser = new CurrencyParserService()
    const commodityParser = new CommodityParserService()
    const updateCurrency = t.mock.method(parser, 'run', async () => 'success' as const)
    const updateCommodities = t.mock.method(commodityParser, 'run', async () => 'error' as const)
    app.decorate('parserService', parser)
    app.decorate('commodityParserService', commodityParser)
    await app.register(zodPlugin)
    await app.register(marketRatesRouter, { prefix: '/api/v2' })

    const response = await app.inject('/api/v2/market/rates')
    assert.equal(response.statusCode, 200)
    const { sections, updated_at, ...legacy } = response.json()
    assert.equal(updated_at, commodityDate.toISOString())
    assert.deepEqual(legacy, currencyService.formatLegacyRates(currencies))
    assert.deepEqual(sections.currency.data, currencyService.formatLegacyRates(currencies.slice(0, 1)).data)
    assert.deepEqual(sections.crypto.data, currencyService.formatLegacyRates(currencies.slice(1, 2)).data)
    assert.equal(sections.currency.currency_symbols.UAH.code, 'UAH')
    assert.equal(sections.currency.currency_symbols.USD.emoji, '🇺🇸')
    assert.equal(sections.crypto.currency_symbols.BTC.code, 'BTC')
    assert.deepEqual(sections.metals, commodityService.formatLegacyRates(commodities.slice(0, 1)))
    assert.deepEqual(sections.commodities, commodityService.formatLegacyRates(commodities.slice(1)))
    assert.equal(getCurrencies.mock.callCount(), 1)
    assert.equal(getCommodities.mock.callCount(), 1)

    const alias = await app.inject('/api/v2/rates')
    assert.equal(alias.statusCode, 200)
    assert.deepEqual(alias.json(), response.json())

    const head = await app.inject({ method: 'HEAD', url: '/api/v2/market/rates?refresh=1' })
    assert.equal(head.statusCode, 200)
    assert.equal(updateCurrency.mock.callCount(), 0)
    assert.equal(updateCommodities.mock.callCount(), 0)

    const updated = await app.inject('/api/v2/market/rates?refresh=1')
    assert.equal(updated.statusCode, 200)
    assert.equal(updated.headers['cache-control'], 'no-store')
    assert.deepEqual(updated.json().refresh, { status: 'partial', currency: 'success', commodities: 'error' })
    assert.equal(updated.json().cache_used, false)
    assert.equal(updated.json().sections.commodities.cache_used, true)
    assert.deepEqual(updated.json().sections.commodities.data, sections.commodities.data)

    const cooldown = await app.inject('/api/v2/rates?refresh=true')
    assert.equal(cooldown.json().refresh.status, 'cooldown')
    assert.equal(cooldown.json().cache_used, true)
    assert.equal(updateCurrency.mock.callCount(), 1)
    assert.equal(updateCommodities.mock.callCount(), 1)
})

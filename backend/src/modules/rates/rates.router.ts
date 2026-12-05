import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { z } from 'zod'
import { getMarketSparklines } from './market-sparklines'
import { marketRatesQuerySchema, marketRatesSchema } from './rates.schema'
import { createMarketRefresh } from './market-refresh'
import type { CurrencyService } from '@/modules/currency/currency.service'

const preciousMetalCodes = new Set(['XAU', 'XAG', 'XPT', 'XPD'])

function formatSectionCurrencies(
    service: CurrencyService,
    rows: Awaited<ReturnType<CurrencyService['getAllCurrencies']>>,
    refreshed?: boolean,
) {
    const section = service.formatLegacyRates(rows, refreshed)
    const currencySymbols: typeof section.currency_symbols = {}

    for (const row of rows) {
        const base = row.baseCurrency.toUpperCase()
        const target = row.targetCurrency.toUpperCase()
        const code = base === 'USD' ? target : base
        currencySymbols[code] ??= { symbol: row.symbol, emoji: row.emoji, name: code, code }
        if (base === 'USD' || target === 'USD') {
            currencySymbols.USD ??= { symbol: '$', emoji: '🇺🇸', name: 'USD', code: 'USD' }
        }
    }

    return { ...section, currency_symbols: currencySymbols }
}

export const marketRatesRouter: FastifyPluginAsyncZod = async fastify => {
    const refreshMarket = createMarketRefresh(
        () => fastify.parserService.run(),
        () => fastify.commodityParserService.run(),
        (source, error) => fastify.log.error({ source, err: error }, 'Market refresh provider failed'),
    )
    fastify.get('/market/sparklines', {
        schema: {
            summary: 'Мини-графики по выбранным активам',
            description: 'Один запрос для таблицы. Для валют цены идут в направлении указанной пары, для сырья и металлов — в единице displayPrice. Доступно до 60 ключей за запрос.',
            tags: ['Currency', 'Commodities'],
            querystring: z.object({
                kind: z.enum(['currency', 'commodities']),
                keys: z.string().transform(value => [...new Set(value.split(',').map(key => key.trim()).filter(Boolean))])
                    .pipe(z.array(z.string().max(64)).min(1).max(60)),
                days: z.enum(['1', '7', '30', '90', '180', '365']).default('1').transform(Number),
            }),
            response: {
                200: z.object({
                    success: z.boolean(),
                    data: z.record(z.string(), z.array(z.object({ createdAt: z.date(), price: z.number() }))),
                }),
            },
        },
    }, async request => {
        const { kind, keys, days } = request.query
        return { success: true, data: await getMarketSparklines(kind, keys, days) }
    })

    for (const route of ['/market/rates', '/rates']) {
        fastify.get(route, {
            schema: {
                summary: 'Валюты, криптовалюты, металлы и сырьё в одном запросе',
                description: 'Верхние поля совместимы с /currency/rates. В sections — четыре группы в формате старых API. Обычный GET читает БД, refresh=1 запускает синхронизацию у источников. updated_at — время записи самой свежей котировки в UTC.',
                tags: ['Currency', 'Commodities'],
                querystring: marketRatesQuerySchema,
                response: { 200: marketRatesSchema },
            },
        }, async (request, reply) => {
            const shouldRefresh = request.method === 'GET' && request.query.refresh
            if (request.query.refresh) reply.header('Cache-Control', 'no-store')
            const refresh = shouldRefresh ? await refreshMarket() : undefined
            const refreshedCurrency = refresh && 'currency' in refresh && refresh.currency !== 'error'
            const refreshedCommodities = refresh && 'commodities' in refresh && refresh.commodities !== 'error'

            const [currencies, commodities] = await Promise.all([
                fastify.currencyService.getAllCurrencies(),
                fastify.commodityService.getAllCommodities(),
            ])
            const fiat = currencies.filter(rate => rate.type === 'fiat' &&
                !preciousMetalCodes.has(rate.baseCurrency.toUpperCase()) &&
                !preciousMetalCodes.has(rate.targetCurrency.toUpperCase()))
            const crypto = currencies.filter(rate => rate.type === 'crypto')
            const metals = commodities.filter(rate => rate.category === 'metals' || rate.category.startsWith('metals_'))
            const products = commodities.filter(rate => rate.category !== 'metals' && !rate.category.startsWith('metals_'))
            let updatedAt: Date | null = null
            for (const entry of [...currencies, ...commodities]) {
                const time = entry.latestRate?.createdAt
                if (time && (!updatedAt || time > updatedAt)) updatedAt = time
            }

            return {
                ...fastify.currencyService.formatLegacyRates(currencies, refreshedCurrency),
                ...(refresh && { refresh }),
                updated_at: updatedAt?.toISOString() ?? null,
                sections: {
                    currency: formatSectionCurrencies(fastify.currencyService, fiat, refreshedCurrency),
                    crypto: formatSectionCurrencies(fastify.currencyService, crypto, refreshedCurrency),
                    metals: fastify.commodityService.formatLegacyRates(metals, refreshedCommodities),
                    commodities: fastify.commodityService.formatLegacyRates(products, refreshedCommodities),
                },
            }
        })
    }
}

import { z } from 'zod'

export const legacyCommodityRatesSchema = z.object({
    success: z.boolean(),
    data: z.record(z.string(), z.any()),
    actual_date: z.string(),
    cache_used: z.boolean(),
    has_24h_comparison: z.boolean(),
})

export const legacyCurrencyRatesSchema = legacyCommodityRatesSchema.extend({
    currency_symbols: z.record(z.string(), z.any()),
})

export const marketRatesQuerySchema = z.object({
    refresh: z.string().optional().transform(value => value === '1' || value === 'true')
        .describe('Обновить валюты, криптовалюты, металлы и сырьё у источников'),
})

const parserStatus = z.enum(['success', 'warning', 'error'])

export const marketRatesSchema = legacyCurrencyRatesSchema.extend({
    refresh: z.discriminatedUnion('status', [
        z.object({ status: z.enum(['completed', 'partial', 'failed']), currency: parserStatus, commodities: parserStatus }),
        z.object({ status: z.literal('running') }),
        z.object({ status: z.literal('cooldown'), retry_after_seconds: z.number().int().positive() }),
    ]).optional(),
    updated_at: z.iso.datetime().nullable(),
    sections: z.object({
        currency: legacyCurrencyRatesSchema,
        crypto: legacyCurrencyRatesSchema,
        metals: legacyCommodityRatesSchema,
        commodities: legacyCommodityRatesSchema,
    }),
})

export function formatLegacyRateDate(date: Date | null) {
    if (!date) return 'N/A'

    return new Intl.DateTimeFormat('ru-RU', {
        day: '2-digit', month: '2-digit', year: 'numeric',
        hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).format(date).replace(',', '')
}

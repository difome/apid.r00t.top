import { Prisma } from '@/generated/prisma/client'
import { prisma } from '@/lib/prisma'
import { serializeQuotePrices } from '../commodities/quote-prices'

type Kind = 'currency' | 'commodities'
type SeriesRow = {
    seriesKey: string
    createdAt: Date
    price: Prisma.Decimal
    usdPerQuoteUnit: Prisma.Decimal | null
    usdPerKg: Prisma.Decimal | null
    usdPerTonne: Prisma.Decimal | null
}
type Point = { createdAt: Date; price: number }

export async function getMarketSparklines(kind: Kind, keys: string[], days: number) {
    const end = new Date()
    const start = new Date(end.getTime() - days * 86_400_000)
    const bucketSeconds = days === 1 ? 1800 : Math.ceil(days / 45) * 86400
    const period = Prisma.sql`r.createdAt >= ${start} AND r.createdAt <= ${end}`
    const keysSql = Prisma.join(keys)
    const quotes = kind === 'currency'
        ? Prisma.sql`
            SELECT r.currencyKey AS seriesKey, r.id, r.createdAt, r.price,
                NULL AS usdPerQuoteUnit, NULL AS usdPerKg, NULL AS usdPerTonne, 0 AS boundary
            FROM Rate r
            WHERE r.currencyKey IN (${keysSql}) AND ${period} AND r.price > 0
            UNION ALL
            SELECT c.\`key\` AS seriesKey, prior.id, CAST(${start} AS DATETIME(3)), prior.price,
                NULL, NULL, NULL, 1 AS boundary
            FROM Currency c
            JOIN Rate prior ON prior.id = (
                SELECT r.id FROM Rate r
                WHERE r.currencyKey = c.\`key\` AND r.createdAt < ${start} AND r.price > 0
                ORDER BY r.createdAt DESC, r.id DESC LIMIT 1
            )
            WHERE c.\`key\` IN (${keysSql})
        `
        : Prisma.sql`
            SELECT c.symbol AS seriesKey, r.id, r.createdAt, r.price,
                r.usdPerQuoteUnit, r.usdPerKg, r.usdPerTonne, 0 AS boundary
            FROM Commodity c
            JOIN CommodityRate r ON r.commodityId = c.id
            WHERE c.symbol IN (${keysSql}) AND ${period}
                AND r.dataIssue IS NULL
                AND r.usdPerQuoteUnit IS NOT NULL
        `

    const rows = await prisma.$queryRaw<SeriesRow[]>`
        WITH quotes AS (${quotes}), ranked AS (
            SELECT quotes.*,
                ROW_NUMBER() OVER (PARTITION BY seriesKey ORDER BY createdAt, id) AS firstPoint,
                COUNT(CASE WHEN boundary = 0 THEN 1 END) OVER (PARTITION BY seriesKey) AS observations,
                ROW_NUMBER() OVER (
                    PARTITION BY seriesKey, FLOOR(TIMESTAMPDIFF(SECOND, ${start}, createdAt) / ${bucketSeconds})
                    ORDER BY createdAt DESC, id DESC
                ) AS bucketEnd
            FROM quotes
        )
        SELECT seriesKey, createdAt, price, usdPerQuoteUnit, usdPerKg, usdPerTonne
        FROM ranked
        WHERE observations > 0 AND (firstPoint = 1 OR bucketEnd = 1)
        ORDER BY seriesKey, createdAt, id
    `

    const series = new Map<string, Point[]>(keys.map(key => [key, []]))
    for (const row of rows) {
        const price = kind === 'currency'
            ? Number(row.price)
            : Number(serializeQuotePrices(row.seriesKey, row).displayPrice?.amount)
        if (Number.isFinite(price) && price > 0) {
            series.get(row.seriesKey)?.push({ createdAt: row.createdAt, price })
        }
    }

    return Object.fromEntries(series)
}

import { Prisma } from '@/generated/prisma/client'
import { prisma } from '@/lib/prisma'
import { fetchQuoteFx } from '@/modules/commodities/quote-fx'
import { getQuoteSpec, quoteSourceUnit, storedQuotePrices } from '@/modules/commodities/quote-prices'

const apply = process.argv.includes('--apply')
const batchSize = 500

async function main() {
    const commodities = await prisma.commodity.findMany({
        orderBy: { id: 'asc' },
        select: { id: true, symbol: true, source: true, unit: true, quoteDenomination: true, kgPerQuoteUnit: true },
    })
    const highWatermark = (await prisma.commodityRate.aggregate({ _max: { id: true } }))._max.id ?? 0
    const fx = commodities.some(({ symbol }) => symbol === 'LC' || symbol === 'RS1')
        ? await fetchQuoteFx('2024-09-01')
        : undefined

    for (const commodity of commodities) {
        const { id, symbol, source } = commodity
        const spec = getQuoteSpec(symbol, source)
        if (!spec) {
            const total = await prisma.commodityRate.count({ where: { commodityId: id, id: { lte: highWatermark } } })
            console.log(`${symbol}: no verified quote unit (${total} rows)`)
            continue
        }

        const unit = quoteSourceUnit(symbol) ?? commodity.unit
        if (apply && (unit !== commodity.unit || commodity.quoteDenomination !== spec.denomination ||
            (commodity.kgPerQuoteUnit?.toString() ?? null) !== spec.kgPerQuoteUnit)) {
            await prisma.commodity.update({
                where: { id },
                data: { unit, quoteDenomination: spec.denomination, kgPerQuoteUnit: spec.kgPerQuoteUnit },
            })
        }

        const missingPrices = spec.kgPerQuoteUnit
            ? [{ usdPerQuoteUnit: null }, { usdPerKg: null }, { usdPerTonne: null }]
            : [{ usdPerQuoteUnit: null }]
        let after = 0
        let pending = 0
        let updated = 0
        let excluded = 0
        for (;;) {
            const batch = await prisma.commodityRate.findMany({
                where: { commodityId: id, dataIssue: null, id: { gt: after, lte: highWatermark }, OR: missingPrices },
                orderBy: { id: 'asc' },
                take: batchSize,
                select: { id: true, price: true, createdAt: true },
            })
            if (batch.length === 0) break

            after = batch[batch.length - 1].id
            const converted = batch.flatMap(row => {
                const price = storedQuotePrices(symbol, source, row.price.toString(), row.createdAt, fx)
                return price.usdPerQuoteUnit == null ? [] : [{ id: row.id, ...price }]
            })
            pending += converted.length
            excluded += batch.length - converted.length
            if (!apply || converted.length === 0) continue

            const ids = Prisma.join(converted.map(row => row.id))
            const quoteAmounts = Prisma.join(converted.map(row => Prisma.sql`WHEN ${row.id} THEN ${row.usdPerQuoteUnit}`), ' ')
            const kgAmounts = Prisma.join(converted.map(row => Prisma.sql`WHEN ${row.id} THEN ${row.usdPerKg ?? null}`), ' ')
            const tonneAmounts = Prisma.join(converted.map(row => Prisma.sql`WHEN ${row.id} THEN ${row.usdPerTonne ?? null}`), ' ')
            updated += await prisma.$executeRaw`
                UPDATE CommodityRate
                SET usdPerQuoteUnit = CASE id ${quoteAmounts} END,
                    usdPerKg = CASE id ${kgAmounts} END,
                    usdPerTonne = CASE id ${tonneAmounts} END
                WHERE commodityId = ${id} AND id IN (${ids})
            `
        }

        console.log(`${symbol}: ${apply ? `${updated} updated` : `${pending} pending`}, ${excluded} unverified`)
    }
}

main().catch(error => {
    console.error(error)
    process.exitCode = 1
}).finally(() => prisma.$disconnect())

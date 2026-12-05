import { prisma } from '@/lib/prisma'
import { commodityRateIssue, symbolsWithInvalidHistory } from '@/modules/commodities/quote-prices'

const batchSize = 1000

async function main() {
    const commodities = await prisma.commodity.findMany({
        where: { symbol: { in: symbolsWithInvalidHistory } },
        orderBy: { symbol: 'asc' },
        select: { id: true, symbol: true, source: true },
    })
    const ceiling = (await prisma.commodityRate.aggregate({ _max: { id: true } }))._max.id ?? 0

    for (const { id, symbol, source } of commodities) {
        let after = 0
        let wrongInstrumentCount = 0
        let invalidPriceCount = 0

        for (;;) {
            const rows = await prisma.commodityRate.findMany({
                where: { commodityId: id, id: { gt: after, lte: ceiling } },
                orderBy: { id: 'asc' },
                select: { id: true, price: true, createdAt: true },
                take: batchSize,
            })
            if (rows.length === 0) break

            after = rows[rows.length - 1].id
            const wrongInstrument: number[] = []
            const invalidPrice: number[] = []
            for (const row of rows) {
                const problem = commodityRateIssue(symbol, source, row.price, row.createdAt)
                if (problem === 'WRONG_INSTRUMENT') wrongInstrument.push(row.id)
                if (problem === 'INVALID_PRICE') invalidPrice.push(row.id)
            }
            wrongInstrumentCount += wrongInstrument.length
            invalidPriceCount += invalidPrice.length

        }

        console.log(`${symbol}: ${wrongInstrumentCount} wrong instrument, ${invalidPriceCount} invalid price, read-only audit`)
    }
}

main().catch(error => {
    console.error(error)
    process.exitCode = 1
}).finally(() => prisma.$disconnect())

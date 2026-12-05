import { Prisma } from '@/generated/prisma/client'

type ForeignCurrency = 'CAD' | 'CNY'
type FxObservation = {
    d: string
    FXUSDCAD?: { v: string }
    FXCNYCAD?: { v: string }
}

const Decimal = Prisma.Decimal.clone({ precision: 40 })
const apiEndpoint = 'https://www.bankofcanada.ca/valet/observations/FXUSDCAD,FXCNYCAD/json'
const dayMs = 86_400_000
const hourMs = 3_600_000

export async function fetchQuoteFx(startDate?: string) {
    const query = startDate ? new URLSearchParams({ start_date: startDate }) : new URLSearchParams({ recent: '10' })
    const response = await fetch(`${apiEndpoint}?${query}`, { signal: AbortSignal.timeout(10_000) })
    if (!response.ok) throw new Error(`Bank of Canada FX: HTTP ${response.status}`)

    const { observations } = await response.json() as { observations?: FxObservation[] }
    const rates = (observations ?? []).flatMap(observation => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(observation.d) || !observation.FXUSDCAD?.v) return []
        const cadPerUsd = new Decimal(observation.FXUSDCAD.v)
        const cadPerCny = observation.FXCNYCAD?.v ? new Decimal(observation.FXCNYCAD.v) : null
        if (!cadPerUsd.isFinite() || !cadPerUsd.isPositive()) return []
        return [{
            at: Date.parse(observation.d) + 22 * hourMs,
            CAD: new Decimal(1).div(cadPerUsd).toFixed(20),
            CNY: cadPerCny?.isFinite() && cadPerCny.isPositive() ? cadPerCny.div(cadPerUsd).toFixed(20) : null,
        }]
    }).sort((a, b) => a.at - b.at)
    if (rates.length === 0) throw new Error('Bank of Canada FX returned no usable observations')

    return (currency: ForeignCurrency, at: Date) => {
        const timestamp = at.getTime()
        for (let index = rates.length - 1; index >= 0; index--) {
            const rate = rates[index]
            if (rate.at <= timestamp && rate[currency] !== null) {
                return timestamp - rate.at <= 7 * dayMs ? rate[currency] : null
            }
        }
        return null
    }
}

export type QuoteFx = Awaited<ReturnType<typeof fetchQuoteFx>>

let cachedFx: { fetchedAt: number; lookup: QuoteFx } | undefined
let pendingFx: Promise<QuoteFx> | undefined

export async function quoteFxForWrite(symbol: string) {
    if (symbol !== 'RS1') return undefined
    if (cachedFx && Date.now() - cachedFx.fetchedAt < hourMs) return cachedFx.lookup
    pendingFx ??= fetchQuoteFx().then(lookup => {
        cachedFx = { fetchedAt: Date.now(), lookup }
        return lookup
    }).finally(() => { pendingFx = undefined })

    try {
        return await pendingFx
    } catch (error) {
        console.warn('Commodity FX refresh failed:', error)
        return cachedFx?.lookup
    }
}

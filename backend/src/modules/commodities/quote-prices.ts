import { Prisma, type CommodityRateIssue } from '@/generated/prisma/client'
import type { QuoteFx } from './quote-fx'

type Denomination = 'USD' | 'USD_CENT' | 'CAD'

const pound = '0.45359237'
const hundredweight = '45.359237'
const troyOunce = '0.0311034768'
const tonne = '1000'

function quote(denomination: Denomination, usdUnit: string, kgPerQuoteUnit?: string) {
    return { denomination, usdUnit, kgPerQuoteUnit: kgPerQuoteUnit ?? null }
}

const dollar = (unit: string, kg?: string) => quote('USD', unit, kg)
const cent = (unit: string, kg: string) => quote('USD_CENT', unit, kg)

const ounceQuote = dollar('troy_oz', troyOunce)
const poundQuote = dollar('lb', pound)
const tonneQuote = dollar('t', tonne)
const centPoundQuote = cent('lb', pound)
const barrelQuote = dollar('bbl')
const gallonQuote = dollar('us_gal')

const quoteBySymbol: Record<string, ReturnType<typeof quote>> = {
    XAU: ounceQuote, XAG: ounceQuote, XPT: ounceQuote, XPD: ounceQuote,
    HG: poundQuote, ALI: tonneQuote, NI: tonneQuote, ZN: tonneQuote,
    PB: tonneQuote, SN: tonneQuote, UXA: poundQuote, CO: poundQuote,
    JBP: tonneQuote, LC: tonneQuote, RS1: quote('CAD', 't', tonne),
    CL1: barrelQuote, CO1: barrelQuote, 'NG/USD': dollar('MMBtu'), XB1: gallonQuote,
    W_1: cent('bushel', '27.2155422'),
    C_1: cent('bushel', '25.40117272'),
    S_1: cent('bushel', '27.2155422'),
    O_1: cent('bushel', '14.51495584'),
    KC1: centPoundQuote, CC1: tonneQuote, SB1: centPoundQuote, CT1: centPoundQuote,
    LH1: centPoundQuote, LC1: centPoundQuote, FC1: centPoundQuote,
    RR1: dollar('cwt', hundredweight), JO1: centPoundQuote,
    LB1: dollar('mbf'), DL1: gallonQuote,
    DA: dollar('cwt', hundredweight), CHE: poundQuote,
}

const investingSymbols = new Set([
    'XAU', 'XAG', 'XPT', 'XPD', 'HG', 'ALI', 'NI', 'ZN', 'PB', 'SN',
    'CL1', 'CO1', 'NG/USD', 'XB1', 'W_1', 'C_1', 'S_1', 'O_1',
    'KC1', 'CC1', 'SB1', 'CT1', 'LH1', 'LC1', 'FC1', 'JO1', 'LB1', 'DL1', 'DA',
])

const Decimal = Prisma.Decimal.clone({ precision: 40 })

export const symbolsWithInvalidHistory = ['CHE', 'CT1', 'LC', 'RR1']

export function acceptedRateFields(symbol: string) {
    return {
        dataIssue: null,
        ...(symbolsWithInvalidHistory.includes(symbol) && { usdPerQuoteUnit: { not: null } }),
    }
}

const mixedHistoryPriceRanges: Readonly<Record<string, { min: number; max?: number }>> = {
    RR1: { min: 1, max: 100 },
    CHE: { min: 1, max: 10 },
    CT1: { min: 1 },
}

export function getQuoteSpec(symbol: string, source: string) {
    if (source !== 'metalcharts' && !(source === 'investing' && investingSymbols.has(symbol))) {
        return undefined
    }

    return Object.hasOwn(quoteBySymbol, symbol) ? quoteBySymbol[symbol] : undefined
}

export function quoteMetadata(symbol: string, source: string) {
    const spec = getQuoteSpec(symbol, source)

    return {
        quoteDenomination: spec?.denomination ?? null,
        kgPerQuoteUnit: spec?.kgPerQuoteUnit ?? null,
    }
}

const lithiumFirstFuturesPrice = Date.parse('2024-09-16T00:00:00Z')
const lithiumFirstUsdPrice = Date.parse('2026-09-28T17:00:00Z')
const latestLegacyRiceDate = Date.parse('2025-11-24T00:00:00Z')
const cheeseFirstFuturesPrice = Date.parse('2024-09-16T00:00:00Z')

function isLegacyRiceInCents(source: string, amount: Prisma.Decimal, at: Date) {
    return source === 'metalcharts' &&
        at.getTime() <= latestLegacyRiceDate && at.getTime() % 86_400_000 === 0 &&
        amount.gte(900) && amount.lte(2500)
}

export function commodityRateIssue(
    symbol: string,
    source: string,
    price: Prisma.Decimal | number | string,
    at: Date,
): CommodityRateIssue | null {
    const amount = new Decimal(price).toDecimalPlaces(4)

    if ((symbol === 'LC' && at.getTime() < lithiumFirstFuturesPrice && amount.lt(250)) ||
        (symbol === 'CHE' && at.getTime() < cheeseFirstFuturesPrice && amount.gt(100))) {
        return 'WRONG_INSTRUMENT'
    }

    if (!amount.isFinite() || amount.lte(0) || (symbol === 'LC' && amount.lt(250))) return 'INVALID_PRICE'

    const range = Object.hasOwn(mixedHistoryPriceRanges, symbol) ? mixedHistoryPriceRanges[symbol] : undefined
    if (range && (amount.lt(range.min) || (range.max != null && amount.gt(range.max))) &&
        !(symbol === 'RR1' && isLegacyRiceInCents(source, amount, at))) {
        return 'INVALID_PRICE'
    }

    return null
}

export function quoteSourceUnit(symbol: string) {
    return symbol === 'CO' ? 'lb' : undefined
}

export function storedQuotePrices(
    symbol: string,
    source: string,
    rawPrice: number | string,
    at = new Date(),
    fx?: QuoteFx,
) {
    const dataIssue = commodityRateIssue(symbol, source, rawPrice, at)
    if (dataIssue) return { dataIssue }

    const spec = getQuoteSpec(symbol, source)
    if (!spec) return {}

    const amount = new Decimal(rawPrice).toDecimalPlaces(4)
    const legacyRiceInCents = symbol === 'RR1' && isLegacyRiceInCents(source, amount, at)

    let usdPerQuoteUnit = spec.denomination === 'USD_CENT' || legacyRiceInCents ? amount.div(100) : amount
    const foreignCurrency = symbol === 'LC' && at.getTime() < lithiumFirstUsdPrice && amount.gte(30_000)
        ? 'CNY'
        : spec.denomination === 'CAD' ? 'CAD' : null
    if (foreignCurrency) {
        const usdRate = fx?.(foreignCurrency, at)
        if (!usdRate) return {}
        usdPerQuoteUnit = usdPerQuoteUnit.times(usdRate)
    }
    const usdPerKg = spec.kgPerQuoteUnit ? usdPerQuoteUnit.div(spec.kgPerQuoteUnit) : null

    return {
        usdPerQuoteUnit: usdPerQuoteUnit.toFixed(8),
        usdPerKg: usdPerKg?.toFixed(8) ?? null,
        usdPerTonne: usdPerKg?.times(1000).toFixed(8) ?? null,
    }
}

type RatePrices = {
    usdPerQuoteUnit?: Prisma.Decimal | null
    usdPerKg?: Prisma.Decimal | null
    usdPerTonne?: Prisma.Decimal | null
}

export const storedPriceSelect = {
    usdPerQuoteUnit: true,
    usdPerKg: true,
    usdPerTonne: true,
} as const

const displayBySymbol: Record<string, string> = {
    W_1: 'kg', C_1: 'kg', S_1: 'kg', O_1: 'kg', RR1: 'kg',
    KC1: 'kg', SB1: 'kg', CT1: 'kg', JO1: 'kg',
    LH1: 'kg', LC1: 'kg', FC1: 'kg', CHE: 'kg',
}

export function serializeQuotePrices(symbol: string, rate?: RatePrices | null) {
    const amounts = [
        ['kg', rate?.usdPerKg],
        ['t', rate?.usdPerTonne],
        [quoteBySymbol[symbol]?.usdUnit, rate?.usdPerQuoteUnit],
    ] as const

    const prices = amounts.flatMap(([unit, amount], index) => {
        if (!unit || amount == null || amounts.findIndex(([key, value]) => key === unit && value != null) !== index) {
            return []
        }
        return [{ amount: amount.toString(), currency: 'USD' as const, unit }]
    })
    const displayUnit = displayBySymbol[symbol] ?? quoteBySymbol[symbol]?.usdUnit

    return {
        displayPrice: prices.find(price => price.unit === displayUnit) ?? null,
        prices,
    }
}

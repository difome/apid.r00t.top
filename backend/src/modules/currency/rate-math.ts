export type CurrencyQuote = { current: number; previous: number }

export function invertQuote({ current, previous }: CurrencyQuote): CurrencyQuote {
    return { current: 1 / current, previous: 1 / previous }
}

export function divideQuotes(left: CurrencyQuote, right: CurrencyQuote): CurrencyQuote {
    return { current: left.current / right.current, previous: left.previous / right.previous }
}

export function quoteChange({ current, previous }: CurrencyQuote) {
    const difference = current - previous
    return {
        diff: Number(difference.toFixed(8)),
        percent: Number((difference / previous * 100).toFixed(2)),
        direction: difference > 0 ? 'up' : difference < 0 ? 'down' : 'stable',
    }
}

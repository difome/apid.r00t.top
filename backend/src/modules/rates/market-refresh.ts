export type ParserSyncStatus = 'success' | 'warning' | 'error'

type RefreshResult =
    | { status: 'completed' | 'partial' | 'failed'; currency: ParserSyncStatus; commodities: ParserSyncStatus }
    | { status: 'running' }
    | { status: 'cooldown'; retry_after_seconds: number }

const cooldownMs = 60_000
const responseWaitMs = 7_000

export function createMarketRefresh(
    syncCurrency: () => Promise<ParserSyncStatus>,
    syncCommodities: () => Promise<ParserSyncStatus>,
    onError: (source: 'currency' | 'commodities', error: unknown) => void,
    waitMs = responseWaitMs,
) {
    let active: Promise<RefreshResult> | undefined
    let availableAt = 0

    const run = async (source: 'currency' | 'commodities', sync: () => Promise<ParserSyncStatus>) => {
        try {
            return await sync()
        } catch (error) {
            onError(source, error)
            return 'error' as const
        }
    }

    return async function refresh(): Promise<RefreshResult> {
        if (!active) {
            const remaining = availableAt - performance.now()
            if (remaining > 0) {
                return { status: 'cooldown', retry_after_seconds: Math.ceil(remaining / 1000) }
            }

            active = Promise.all([run('currency', syncCurrency), run('commodities', syncCommodities)])
                .then(([currency, commodities]): RefreshResult => ({
                    status: currency === 'success' && commodities === 'success' ? 'completed'
                        : currency === 'error' && commodities === 'error' ? 'failed' : 'partial',
                    currency,
                    commodities,
                })).finally(() => {
                    availableAt = performance.now() + cooldownMs
                    active = undefined
                })
        }

        let timer: ReturnType<typeof setTimeout> | undefined
        try {
            return await Promise.race([
                active,
                new Promise<RefreshResult>(resolve => {
                    timer = setTimeout(() => resolve({ status: 'running' }), waitMs)
                }),
            ])
        } finally {
            clearTimeout(timer)
        }
    }
}

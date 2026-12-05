import { z } from 'zod'

export const historyDateFields = {
    startDate: z.iso.date().optional().describe('Первый день в UTC, YYYY-MM-DD'),
    endDate: z.iso.date().optional().describe('Последний день в UTC, включительно'),
}

export function validHistoryDateRange(query: { startDate?: string; endDate?: string }) {
    if (!query.startDate && !query.endDate) return true
    return Boolean(query.startDate && query.endDate && query.startDate <= query.endDate)
}

export type HistoryDateRange = { start: Date; end: Date }

export function historyDateRange(startDate?: string, endDate?: string): HistoryDateRange | undefined {
    if (!startDate || !endDate) return undefined
    return {
        start: new Date(`${startDate}T00:00:00.000Z`),
        end: new Date(`${endDate}T23:59:59.999Z`),
    }
}

export function dailyHistory<T extends { createdAt: Date }>(rates: T[]) {
    const daily = new Map<string, T>()
    for (const rate of rates) daily.set(rate.createdAt.toISOString().slice(0, 10), rate)
    const points = Array.from(daily.values())
    const last = points.length - 1
    if (points.length <= 200) return points

    return Array.from({ length: 200 }, (_, index) => points[Math.round(index * last / 199)])
}

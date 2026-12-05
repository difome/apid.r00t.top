import { api } from '@/lib/api'
import type { ApiResponse } from './types'
import type { HistoryPoint, HistoryResponse, ListResponse } from '@/types/market'

export const fetchCurrencies = async () => {
  const { data } = await api.get<ApiResponse>('/currency/rates/list')
  return data
}

export const fetchHistory = async (
  key: string,
  days: number = 30,
  year?: number,
  startDate?: string,
  endDate?: string,
  basePath: string = '/currency'
) => {
  const range = startDate && endDate ? { startDate, endDate } : year ? { year } : { days }
  const params = { ...range, ...(basePath === '/commodities' ? { include: 'prices' } : {}) }
  const { data } = await api.get<HistoryResponse>(`${basePath}/rates/${encodeURIComponent(key)}/history`, { params })
  return data
}

export const fetchAvailableYears = async (key: string, basePath: string = '/currency') => {
  const { data } = await api.get<ListResponse<number>>(`${basePath}/rates/${encodeURIComponent(key)}/years`)
  return data
}

export const convertCurrency = async (amount: number, from: string, to: string[]) => {
  const { data } = await api.post('/currency/convert', {
    amount,
    from_currency: from.toLowerCase(),
    to_currencies: to.map((t) => t.toLowerCase()),
    exclude_source: true,
  })
  return data
}

export const syncRates = async () => {
  const { data } = await api.post('/currency/rates/sync')
  return data
}

export async function fetchSparklines(kind: 'currency' | 'commodities', keys: string[], days: number, signal: AbortSignal) {
  const batches = Array.from({ length: Math.ceil(keys.length / 60) }, (_, index) => keys.slice(index * 60, index * 60 + 60))
  const responses = await Promise.all(batches.map(async batch => {
    const { data } = await api.get<{ data: Record<string, HistoryPoint[]> }>('/market/sparklines', {
      params: { kind, keys: batch.join(','), days },
      signal,
    })
    return data.data
  }))
  return Object.assign({}, ...responses) as Record<string, HistoryPoint[]>
}

import { describe, expect, it } from 'vitest'
import { commodityToMarketAsset, marketDisplayAmount, marketTrend } from './market'
import { toChartPoints } from './history-chart'
import type { MarketAsset } from '@/types/market'

describe('market display', () => {
  it('uses persisted prices and keeps the same commodity unit through history', () => {
    const dollarsPerKg = { amount: '0.20434037', currency: 'USD', unit: 'kg' }
    const wheat = commodityToMarketAsset({
      symbol: 'W_1',
      name: 'Wheat',
      latestRate: { price: '556.1234' },
      displayPrice: dollarsPerKg,
    }, 'uk')

    expect(marketDisplayAmount(wheat, 'USD', {})).toBe(0.20434037)
    expect(marketDisplayAmount(wheat, 'UAH', { usd_to_uah: 45 })).toBeCloseTo(9.19531665)
    expect(marketDisplayAmount({ ...wheat, displayPrice: null }, 'USD', {})).toBeNull()
    expect(toChartPoints([
      { createdAt: '2026-11-03T23:30:00.000Z', price: 556.1234, displayPrice: dollarsPerKg },
      { createdAt: '2026-11-04T23:30:00.000Z', price: 556.1234 },
    ], 'en', false, 'kg')).toMatchObject([{ price: 0.20434037, date: 'Nov 3' }])
  })

  it('uses the inverted percentage when displaying the quote currency as a USD price', () => {
    const euro: MarketAsset = {
      key: 'usd_to_eur',
      name: 'USD/EUR',
      type: 'fiat',
      baseCurrency: 'USD',
      targetCurrency: 'EUR',
      latestRate: { price: 1.1 },
      stats24h: { oldPrice: 1, diff: 0.1, percent: 10, direction: 'up' },
    }

    expect(marketDisplayAmount(euro, 'USD', {})).toBeCloseTo(0.90909091)
    expect(marketTrend(euro).percent).toBeCloseTo(-9.090909)
    expect(marketTrend(euro).direction).toBe('down')
  })
})

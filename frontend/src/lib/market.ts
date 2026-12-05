import type { CommodityApiItem, MarketAsset, TrendDirection } from '@/types/market'

const commodityEmoji: Record<string, string> = {
  XAU: '🥇',
  XAG: '🥈',
  CL1: '🛢️',
  HG: '🧱',
  LC: '🔋',
}

const toNumber = (value: number | string | null | undefined, fallback = 0) => {
  const num = Number(value)
  return Number.isFinite(num) ? num : fallback
}

const toDirection = (value: TrendDirection | null | undefined, fallback: TrendDirection): TrendDirection => {
  return value || fallback
}

export function commodityToMarketAsset(item: CommodityApiItem, lang: string): MarketAsset {
  const localizedName = lang === 'uk' ? (item.nameUa || item.name) : (item.nameRu || item.name)
  const currentPrice = toNumber(item.latestRate?.price ?? item.rate)
  const diff = toNumber(item.stats24h?.diff ?? item.change?.absolute)
  const percent = toNumber(item.stats24h?.percent ?? item.change?.percent)
  const direction = toDirection(item.stats24h?.direction ?? item.change?.direction, 'stable')

  return {
    key: item.symbol,
    name: localizedName,
    type: 'commodity',
    displayPrice: item.displayPrice ?? null,
    emoji: commodityEmoji[item.symbol] || '📦',
    latestRate: {
      price: currentPrice,
      diff,
      diffPercent: percent,
      direction,
      createdAt: item.latestRate?.createdAt,
    },
    stats24h: {
      oldPrice: toNumber(item.stats24h?.oldPrice ?? item.rate, currentPrice),
      diff,
      percent,
      direction,
    },
    baseName: localizedName,
    baseCurrency: item.symbol,
    targetCurrency: 'USD',
  }
}

export function getLatestUpdateTime(items: MarketAsset[]) {
  const times = items
    .map(item => item.latestRate.createdAt ? new Date(item.latestRate.createdAt).getTime() : NaN)
    .filter(Number.isFinite)

  return times.length > 0 ? new Date(Math.max(...times)) : null
}

export function isInvertedMarketPair(asset: MarketAsset) {
  return asset.type !== 'commodity' &&
    asset.baseCurrency.toUpperCase() === 'USD' && asset.targetCurrency.toUpperCase() !== 'USD'
}

function usdToCurrency(code: string, rates: Record<string, number>) {
  if (code === 'USD') return 1
  const target = code.toLowerCase()
  const direct = rates[`usd_to_${target}`]
  if (direct > 0) return direct
  const reverse = rates[`${target}_to_usd`]
  return reverse > 0 ? 1 / reverse : null
}

export function marketDisplayAmount(asset: MarketAsset, currency: string, rates: Record<string, number>) {
  const factor = usdToCurrency(currency, rates)
  if (factor === null) return null

  if (asset.type === 'commodity') {
    if (!asset.displayPrice) return null
    return Number(asset.displayPrice.amount) * factor
  }

  const raw = Number(asset.latestRate.price)
  if (!Number.isFinite(raw) || raw <= 0) return null
  if (isInvertedMarketPair(asset)) return factor / raw

  const target = usdToCurrency(asset.targetCurrency.toUpperCase(), rates)
  return target !== null ? raw * factor / target : null
}

export function marketTrend(asset: MarketAsset) {
  if (!isInvertedMarketPair(asset)) return asset.stats24h
  const raw = Number(asset.latestRate.price)
  const old = asset.stats24h.oldPrice
  const percent = raw > 0 && old > 0 ? (old / raw - 1) * 100 : 0

  return { percent, direction: percent > 0 ? 'up' : percent < 0 ? 'down' : 'stable' }
}

const marketUnits: Record<string, [string, string]> = {
  kg: ['кг', 'кг'], t: ['т', 'т'], bbl: ['барель', 'баррель'],
  troy_oz: ['тр. унцію', 'тр. унцию'], lb: ['фунт', 'фунт'],
  bushel: ['бушель', 'бушель'], us_gal: ['галон США', 'галлон США'],
  cwt: ['100 фунтів', '100 фунтов'], mbf: ['тис. доскових футів', 'тыс. досковых футов'],
  MMBtu: ['млн БТЕ', 'млн БТЕ'],
}

export function marketUnitLabel(unit: string, lang: string) {
  return marketUnits[unit]?.[lang === 'uk' ? 0 : 1] ?? unit
}

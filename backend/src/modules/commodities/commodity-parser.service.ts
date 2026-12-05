import type { ParserSyncStatus } from '@/modules/rates/market-refresh'
import { acceptedRateFields, quoteMetadata, quoteSourceUnit, storedQuotePrices } from './quote-prices'
import { quoteFxForWrite } from './quote-fx'
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import { prisma } from '@/lib/prisma';
import { config } from '@/config';
import https from 'https';

const AUTH_FILE = path.join(process.cwd(), 'mc_auth.json');
const API_URL = config.providers.metalchartsApiUrl;
const TIMEOUT = 20000;

const TRANSLATIONS: Record<string, { en: string, ru: string, uk: string }> = {
    // Metals
    'XAU': { en: 'Gold', ru: 'Золото', uk: 'Золото' },
    'XAG': { en: 'Silver', ru: 'Серебро', uk: 'Срібло' },
    'XPT': { en: 'Platinum', ru: 'Платина', uk: 'Платина' },
    'XPD': { en: 'Palladium', ru: 'Палладий', uk: 'Паладій' },
    'HG': { en: 'Copper', ru: 'Медь', uk: 'Мідь' },
    'ALI': { en: 'Aluminum', ru: 'Алюминий', uk: 'Алюміній' },
    'NI': { en: 'Nickel', ru: 'Никель', uk: 'Нікель' },
    'ZN': { en: 'Zinc', ru: 'Цинк', uk: 'Цинк' },
    'PB': { en: 'Lead', ru: 'Свинец', uk: 'Свинець' },
    'SN': { en: 'Tin', ru: 'Олово', uk: 'Олово' },
    'LC': { en: 'Lithium', ru: 'Литий', uk: 'Літій' },
    'UXA': { en: 'Uranium', ru: 'Уран', uk: 'Уран' },
    'JBP': { en: 'Steel', ru: 'Сталь', uk: 'Сталь' },
    
    // Commodities
    'CL1': { en: 'Crude Oil', ru: 'Нефть', uk: 'Нафта' },
    'CO1': { en: 'Brent', ru: 'Нефть Brent', uk: 'Нафта Brent' },
    'NG/USD': { en: 'Natural Gas', ru: 'Природный газ', uk: 'Природний газ' },
    'XB1': { en: 'Gasoline', ru: 'Бензин', uk: 'Бензин' },
    'W_1': { en: 'Wheat', ru: 'Пшеница', uk: 'Пшениця' },
    'KC1': { en: 'Coffee', ru: 'Кофе', uk: 'Кава' },
    'CC1': { en: 'Cocoa', ru: 'Какао', uk: 'Какао' },
    'C_1': { en: 'Corn', ru: 'Кукуруза', uk: 'Кукурудза' },
    'S_1': { en: 'Soybeans', ru: 'Соевые бобы', uk: 'Соєві боби' },
    'SB1': { en: 'Sugar', ru: 'Сахар', uk: 'Цукор' },
    'CT1': { en: 'Cotton', ru: 'Хлопок', uk: 'Бавовна' },
    'LH1': { en: 'Lean Hogs', ru: 'Свинина', uk: 'Свинина' },
    'LC1': { en: 'Live Cattle', ru: 'Живой скот', uk: 'Жива худоба' },
    'O_1': { en: 'Oat', ru: 'Овес', uk: 'Овес' },
    'RR1': { en: 'Rice', ru: 'Рис', uk: 'Рис' },
    'JO1': { en: 'Orange Juice', ru: 'Апельсиновый сок', uk: 'Апельсиновий сік' },
    'FC1': { en: 'Feeder Cattle', ru: 'Скот на откорме', uk: 'Худоба на відгодівлі' },
    'RS1': { en: 'Canola', ru: 'Канола', uk: 'Канола' },
    'LB1': { en: 'Lumber', ru: 'Древесина', uk: 'Деревина' },
    'DL1': { en: 'Ethanol', ru: 'Этанол', uk: 'Етанол' },
    'DA': { en: 'Milk', ru: 'Молоко', uk: 'Молоко' },
    'CHE': { en: 'Cheese', ru: 'Сыр', uk: 'Сир' },
};

export class CommodityParserService {
    private activeRun?: Promise<ParserSyncStatus>;

    private async getAuthViaPlaywright() {
        console.log("[*] Getting fresh auth via Playwright...");
        const browser = await chromium.launch({ headless: true, timeout: TIMEOUT });
        try {
            const ctx = await browser.newContext({
                userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36"
            });
            const page = await ctx.newPage();
            let token = "";

            page.on('response', response => {
                if (response.url().includes('/api/prices')) {
                    const reqToken = response.request().headers()['x-mc-token'];
                    if (reqToken) token = reqToken;
                }
            });

            try {
                await page.goto("https://metalcharts.org/", { waitUntil: "domcontentloaded", timeout: TIMEOUT });
            
                // Wait for the token to be captured by the response interceptor
                let waitTime = 0;
                while (!token && waitTime < 10000) {
                    await new Promise(resolve => setTimeout(resolve, 500));
                    waitTime += 500;
                }
            } catch (e) {
                console.log("Goto timeout or error, proceeding anyway:", e);
            }

            const cookiesArr = await ctx.cookies();
            const cookies = cookiesArr.reduce((acc, c) => {
                acc[c.name] = c.value;
                return acc;
            }, {} as Record<string, string>);

            if (!token) throw new Error("MetalCharts did not return a session token");

            return {
                cookies,
                token,
                timestamp: Date.now()
            };
        } finally {
            await browser.close();
        }
    }

    private loadAuth() {
        if (fs.existsSync(AUTH_FILE)) {
            try {
                const data = JSON.parse(fs.readFileSync(AUTH_FILE, 'utf-8'));
                if (Date.now() - data.timestamp < 10 * 60 * 1000) { // 10 mins
                    return data;
                }
            } catch (e) { }
        }
        return null;
    }

    private saveAuth(auth: any) {
        fs.writeFileSync(AUTH_FILE, JSON.stringify(auth, null, 2));
    }

    private async ensureAuth() {
        let auth = this.loadAuth();
        if (!auth || !auth.token) {
            auth = await this.getAuthViaPlaywright();
            if (auth.token) this.saveAuth(auth);
        }
        return auth;
    }

    private async fetchPrices(auth: any, url: string) {
        const cookieStr = Object.entries(auth.cookies).map(([k, v]) => `${k}=${v}`).join('; ');

        return new Promise((resolve, reject) => {
            const req = https.get(url, {
                signal: AbortSignal.timeout(TIMEOUT),
                headers: {
                    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
                    "Cookie": cookieStr,
                    "x-mc-token": auth.token,
                    "x-requested-with": "XMLHttpRequest",
                    "Referer": "https://metalcharts.org/",
                    "Accept": "application/json, text/plain, */*",
                }
            }, (res) => {
                res.on('error', reject);
                if (res.statusCode !== 200) {
                    res.resume();
                    reject(new Error("MetalCharts HTTP " + res.statusCode));
                    return;
                }
                let data = '';
                res.on('data', chunk => data += chunk);
                res.on('end', () => {
                    try {
                        resolve(JSON.parse(data));
                    } catch (e) {
                        reject(e);
                    }
                });
            });
            req.on('error', reject);
            req.end();
        });
    }

    private async processData(auth: any, url: string, category: string) {
        const res: any = await this.fetchPrices(auth, url);
        if (!res?.success) throw new Error('MetalCharts response did not report success');

        const items = Array.isArray(res.data) ? res.data : res.data?.items;
        if (!Array.isArray(items) || items.length === 0) throw new Error('MetalCharts returned no quotes');

        let updated = 0;
        let failed = 0;
        const logLines: string[] = [];

        for (const info of items) {
            const sym = info?.symbol || info?.ticker || info?.code;
            const price = Number(info?.price ?? info?.currentPrice ?? info?.rate);
            if (typeof sym !== 'string' || !sym || !Number.isFinite(price) || price <= 0) {
                failed++;
                logLines.push(`Quote unavailable: ${typeof sym === 'string' ? sym : category}`);
                continue;
            }

            try {
                const change = Number(info.changePercent24h ?? info.changePercent ?? info.percentChange ?? 0);
                const translations = TRANSLATIONS[sym] || { en: info.name || sym, ru: info.name || sym, uk: info.name || sym };
                const commodity = await prisma.commodity.upsert({
                    where: { symbol: sym },
                    create: {
                        symbol: sym,
                        name: translations.en,
                        nameRu: translations.ru,
                        nameUa: translations.uk,
                        category,
                        unit: quoteSourceUnit(sym) ?? 'oz',
                        source: 'metalcharts',
                        ...quoteMetadata(sym, 'metalcharts'),
                        enabled: true,
                        order: 0,
                    },
                    update: {
                        name: translations.en,
                        unit: quoteSourceUnit(sym),
                        nameRu: translations.ru,
                        nameUa: translations.uk,
                        category,
                        source: 'metalcharts',
                        ...quoteMetadata(sym, 'metalcharts'),
                    },
                });

                const lastRate = await prisma.commodityRate.findFirst({
                    where: { commodityId: commodity.id, ...acceptedRateFields(sym) },
                    orderBy: { createdAt: 'desc' },
                });
                const fx = await quoteFxForWrite(sym);
                const createdAt = new Date();
                const prices = storedQuotePrices(sym, 'metalcharts', price, createdAt, fx);
                await prisma.commodityRate.create({
                    data: {
                        commodityId: commodity.id,
                        price,
                        ...prices,
                        changePercent24h: Number.isFinite(change) ? change : null,
                        createdAt,
                    },
                });

                if (prices.dataIssue) {
                    failed++;
                    logLines.push(`Quote rejected: ${sym} (${prices.dataIssue})`);
                } else if (sym === 'RS1' && prices.usdPerTonne == null) {
                    failed++;
                    logLines.push(`USD conversion unavailable: ${sym}`);
                } else {
                    updated++;
                    const previousPrice = lastRate ? Number(lastRate.price) : price;
                    const direction = price > previousPrice ? 'up' : price < previousPrice ? 'down' : 'unchanged';
                    logLines.push(`${sym}: ${price} (${direction})`);
                }
            } catch (error) {
                failed++;
                logLines.push(`Failed to store ${sym}: ${error instanceof Error ? error.message : error}`);
            }
        }

        return { updated, failed, logLines };
    }

    run(): Promise<ParserSyncStatus> {
        return this.activeRun ??= this.sync().finally(() => {
            this.activeRun = undefined;
        });
    }

    private async sync(): Promise<ParserSyncStatus> {
        let updated = 0;
        let failed = 0;
        const allLogs: string[] = [];
        const targets = [
            { url: 'https://metalcharts.org/api/metals?sort=default&order=desc', category: 'metals' },
            { url: 'https://metalcharts.org/api/commodities?sort=relevance&order=asc', category: 'commodities' },
        ];

        try {
            let auth = await this.ensureAuth();
            for (const target of targets) {
                try {
                    let result;
                    try {
                        result = await this.processData(auth, target.url, target.category);
                    } catch {
                        auth = await this.getAuthViaPlaywright();
                        this.saveAuth(auth);
                        result = await this.processData(auth, target.url, target.category);
                    }
                    updated += result.updated;
                    failed += result.failed;
                    allLogs.push(...result.logLines);
                } catch (error) {
                    failed++;
                    allLogs.push(`Failed to read ${target.category}: ${error instanceof Error ? error.message : error}`);
                }
            }
        } catch (error) {
            failed++;
            allLogs.push(`Critical error: ${error instanceof Error ? error.message : error}`);
        }

        const status = updated === 0 ? 'error' : failed > 0 ? 'warning' : 'success';
        const summary = `Commodities sync completed. Updated: ${updated}; failed: ${failed}`;
        await prisma.parsingLog.create({
            data: { status, source: 'commodities', message: `${summary}; ${allLogs.join('; ')}` },
        });

        const thirtyDaysAgo = new Date();
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
        await prisma.parsingLog.deleteMany({
            where: { source: 'commodities', createdAt: { lt: thirtyDaysAgo } },
        });

        return status;
    }
}

import assert from 'node:assert/strict'
import { test } from 'node:test'
import Fastify from 'fastify'
import type { Prisma } from '@/generated/prisma/client'
import { prisma } from '@/lib/prisma'
import { memesRouter } from '@/modules/memes/memes.router'
import hooksPlugin from '@/plugins/hooks'
import zodPlugin from '@/plugins/zod'

test('records the JSON sent by both meme routes in the traffic log', async (t) => {
    const app = Fastify({ routerOptions: { ignoreTrailingSlash: true } })
    const findBannedIps = prisma.bannedIp.findMany
    const createTrafficLog = prisma.apiRequestLog.create
    const logTraffic = t.mock.fn(async (_request: Prisma.ApiRequestLogCreateArgs) => ({}))
    Object.assign(prisma.bannedIp, { findMany: async () => [] })
    Object.assign(prisma.apiRequestLog, { create: logTraffic })
    t.after(async () => {
        await app.close()
        Object.assign(prisma.bannedIp, { findMany: findBannedIps })
        Object.assign(prisma.apiRequestLog, { create: createTrafficLog })
    })

    app.decorate('redis', { status: 'end' })
    let providerAvailable = true
    app.decorate('memeService', {
        async getRandomMeme() {
            if (!providerAvailable) throw new Error('Meme provider unavailable')
            return {
                success: true,
                data: {
                    result: {
                        image: 'https://media.example.test/picture.jpg',
                        description: 'Test meme',
                        source: 'example.test',
                    },
                },
            }
        },
    })
    await app.register(zodPlugin)
    await app.register(hooksPlugin)
    await app.register(memesRouter, { prefix: '/api/v2/meme' })
    await app.register(memesRouter, { prefix: '/api/v2/memes' })
    app.get('/api/v2/other', async () => ({ success: true }))

    for (const path of ['/api/v2/meme', '/api/v2/memes/']) {
        const reply = await app.inject({ url: path + '?lang=ru' })
        assert.equal(reply.statusCode, 200)
        assert.equal(reply.json().data.result.source, 'example.test')
        assert.equal(reply.json().data.result.description, 'Test meme')
        const logged = logTraffic.mock.calls.at(-1)?.arguments[0].data
        assert.ok(logged?.query)
        assert.equal(logged.path, path)
        assert.ok(logged.response)
        assert.deepEqual(JSON.parse(logged.response), {
            statusCode: 200,
            imageHost: 'media.example.test',
            body: reply.json(),
        })
        assert.deepEqual(JSON.parse(logged.query), { lang: 'ru' })
    }

    const unrelated = await app.inject({ url: '/api/v2/other' })
    assert.equal(unrelated.statusCode, 200)
    assert.equal(logTraffic.mock.calls.at(-1)?.arguments[0].data.response, null)

    const head = await app.inject({ method: 'HEAD', url: '/api/v2/meme' })
    assert.equal(head.statusCode, 200)
    assert.equal(logTraffic.mock.calls.at(-1)?.arguments[0].data.response, null)

    providerAvailable = false
    const failed = await app.inject({ url: '/api/v2/meme' })
    assert.equal(failed.statusCode, 500)
    const failedResponse = logTraffic.mock.calls.at(-1)?.arguments[0].data.response
    assert.ok(failedResponse)
    assert.deepEqual(JSON.parse(failedResponse), {
        statusCode: 500,
        imageHost: null,
        body: failed.json(),
    })
})

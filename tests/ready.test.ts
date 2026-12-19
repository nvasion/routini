// GET /api/ready: does this server reach its database? For monitoring.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { makeTestApp, type TestApp } from './helpers/testApp'

let t: TestApp
beforeEach(async () => {
  t = await makeTestApp()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(async () => {
  vi.restoreAllMocks()
  await t.close()
})

describe('GET /api/ready', () => {
  it('answers 200 from a real query, without signing in', async () => {
    const query = vi.spyOn(t.ctx.db, 'query')
    const res = await t.request.get('/api/ready')
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ status: 'ok' })
    expect(res.headers['cache-control']).toBe('no-store')
    expect(query).toHaveBeenCalledOnce()
  })

  it('answers 503 without saying why when the database is down', async () => {
    vi.spyOn(t.ctx.db, 'query').mockRejectedValue(new Error('connect ECONNREFUSED db.internal:25060'))
    const res = await t.request.get('/api/ready')
    expect(res.status).toBe(503)
    expect(res.body).toEqual({ status: 'unavailable' })
  })

  it('answers 503 when the database never answers', async () => {
    vi.spyOn(t.ctx.db, 'query').mockReturnValue(new Promise(() => {}))
    expect((await t.request.get('/api/ready')).status).toBe(503)
  })

  // App Platform and Compose restart the server when /health fails, so a database outage must not reach it.
  it('leaves /health alone', async () => {
    const query = vi.spyOn(t.ctx.db, 'query').mockRejectedValue(new Error('down'))
    expect((await t.request.get('/health')).status).toBe(200)
    expect(query).not.toHaveBeenCalled()
  })
})

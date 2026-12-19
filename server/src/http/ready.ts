// GET /api/ready: 200 when the database answers a query, else 503. For
// monitoring. /health stays independent of the database because App Platform
// and Compose restart the server when that one fails.

import type { RequestHandler } from 'express'
import type { AppContext } from './common.js'

const READY_TIMEOUT_MS = 3000

export function readyHandler(ctx: Pick<AppContext, 'db'>): RequestHandler {
  return async (_req, res) => {
    res.set('Cache-Control', 'no-store')
    let timer: NodeJS.Timeout | undefined
    try {
      const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`no answer in ${READY_TIMEOUT_MS} ms`)), READY_TIMEOUT_MS)
      })
      await Promise.race([ctx.db.query('SELECT 1'), timeout])
      res.json({ status: 'ok' })
    } catch (err) {
      // The endpoint is public, so the reason only goes to the log.
      console.error('[ready] database check failed:', (err as Error).message)
      res.status(503).json({ status: 'unavailable' })
    } finally {
      clearTimeout(timer)
    }
  }
}

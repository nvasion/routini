// Settings → General: what the plan sets and the org only reads.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, screen } from '@testing-library/react'
import { baseRoutes, FakeEventSource, mockFetch, ORG, renderAt } from '../test/harness'

beforeEach(() => {
  FakeEventSource.instances = []
  vi.stubGlobal('EventSource', FakeEventSource)
  localStorage.clear()
  sessionStorage.clear()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('general settings', () => {
  it('says how long run history is kept', async () => {
    mockFetch(baseRoutes())
    renderAt('/o/acme/settings')
    expect(await screen.findByText('Run history: successful and canceled runs are kept 7 days, failed runs 90 days.')).toBeTruthy()
  })

  it('says "1 day" for a one-day window', async () => {
    mockFetch(baseRoutes({ 'GET /api/orgs/acme': () => ({ org: { ...ORG, limits: { ...ORG.limits, keepSucceededRunsDays: 1 } } }) }))
    renderAt('/o/acme/settings')
    expect(await screen.findByText('Run history: successful and canceled runs are kept 1 day, failed runs 90 days.')).toBeTruthy()
  })
})

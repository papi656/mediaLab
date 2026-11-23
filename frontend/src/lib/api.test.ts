import { afterEach, describe, expect, test, vi } from 'vitest'

import { ApiError, api } from '@/lib/api'

/**
 * Cloudflare Access (D14) fails differently from the app: an expired edge session is a
 * cross-origin `302`, which the browser cannot read, so `fetch` rejects with a `TypeError`
 * and there is no status code to branch on. The only recovery is a top-level navigation,
 * so the message has to say that instead of "Request failed".
 */
describe('request() behind Cloudflare Access', () => {
  afterEach(() => vi.unstubAllGlobals())

  test('an unreadable Access redirect becomes an actionable message', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
    )

    const error = await api.me().catch((cause: unknown) => cause)

    expect(error).toBeInstanceOf(ApiError)
    expect((error as ApiError).status).toBe(0)
    expect((error as ApiError).message).toContain('Reload the page')
  })

  test('a genuine network failure is not relabelled as an Access expiry', async () => {
    const abort = new DOMException('aborted', 'AbortError')
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(abort)),
    )

    await expect(api.me()).rejects.toBe(abort)
  })
})

import type { UniRequestTransport } from '../src/api/request'
import { describe, expect, it, vi } from 'vitest'
import {
  createHttpRequestClient,
  HttpRequestError,
} from '../src/api/request'

function successResult(data: unknown, statusCode = 200): UniNamespace.RequestSuccessCallbackResult {
  return {
    data: data as UniNamespace.RequestSuccessCallbackResult['data'],
    statusCode,
    header: {},
    cookies: [],
  }
}

describe('http request client', () => {
  it('builds a typed JSON request with bearer authorization', async () => {
    let captured: UniNamespace.RequestOptions | undefined
    const transport: UniRequestTransport = (options) => {
      captured = options
      options.success?.(successResult({ ok: true }))
    }
    const client = createHttpRequestClient({
      baseUrl: 'https://api.example.com/',
      timeoutMs: 8_000,
      transport,
    })

    await expect(client.request<{ ok: boolean }>({
      path: '/api/v1/me/phone/bind',
      method: 'POST',
      accessToken: 'secret-token',
      body: { proof: 'value' },
    })).resolves.toEqual({ ok: true })

    expect(captured).toMatchObject({
      url: 'https://api.example.com/api/v1/me/phone/bind',
      method: 'POST',
      timeout: 8_000,
      header: {
        'Accept': 'application/json',
        'Content-Type': 'application/json',
        'Authorization': 'Bearer secret-token',
      },
      data: { proof: 'value' },
    })
  })

  it('maps unauthorized and server errors without relying on display messages', async () => {
    const client = createHttpRequestClient({
      baseUrl: 'https://api.example.com',
      transport(options) {
        options.success?.(successResult({
          code: 'ACCESS_TOKEN_EXPIRED',
          message: 'expired',
          requestId: 'request-1',
        }, 401))
      },
    })

    const error = await client.request({ path: '/api/v1/me' }).catch(value => value)
    expect(error).toBeInstanceOf(HttpRequestError)
    expect(error).toMatchObject({
      kind: 'unauthorized',
      statusCode: 401,
      code: 'ACCESS_TOKEN_EXPIRED',
      requestId: 'request-1',
    })
  })

  it('maps transport failures and rejects external paths', async () => {
    const client = createHttpRequestClient({
      baseUrl: 'https://api.example.com',
      transport(options) {
        options.fail?.({ errMsg: 'request:fail errcode:-102 net::ERR_CONNECTION_REFUSED' })
      },
    })

    await expect(client.request({ path: '/api/v1/me' })).rejects.toMatchObject({
      kind: 'network',
      message: '暂时无法连接服务，请稍后重试。',
    })
    await expect(client.request({ path: 'https://evil.example/token' })).rejects.toMatchObject({
      kind: 'configuration',
    })
  })

  it('logs development transport diagnostics without request credentials or query strings', async () => {
    vi.stubEnv('DEV', true)
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const client = createHttpRequestClient({
        baseUrl: 'https://api.example.com',
        transport(options) {
          options.fail?.({
            errMsg: 'request:fail net::ERR_CONNECTION_REFUSED https://api.example.com/login?code=private-code',
          })
        },
      })

      await expect(client.request({
        path: '/api/v1/auth/wechat/login?code=private-code',
        method: 'POST',
        accessToken: 'private-token',
        body: { code: 'private-code' },
      })).rejects.toMatchObject({ kind: 'network' })

      expect(warning).toHaveBeenCalledExactlyOnceWith('[Contexta] API request failed', {
        method: 'POST',
        path: '/api/v1/auth/wechat/login',
        errMsg: 'request:fail net::ERR_CONNECTION_REFUSED [url]',
      })

      vi.stubEnv('DEV', false)
      warning.mockClear()
      await expect(client.request({ path: '/api/v1/me' })).rejects.toMatchObject({ kind: 'network' })
      expect(warning).not.toHaveBeenCalled()
    }
    finally {
      warning.mockRestore()
      vi.unstubAllEnvs()
    }
  })
})

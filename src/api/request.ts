export type HttpRequestMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
export type HttpRequestErrorKind
  = | 'configuration'
    | 'network'
    | 'server'
    | 'unauthorized'

export interface HttpRequestOptions {
  path: string
  method?: HttpRequestMethod
  body?: unknown
  accessToken?: string
  headers?: Record<string, string>
  credentials?: 'include' | 'omit'
}

export interface HttpRequestClient {
  request: <T>(options: HttpRequestOptions) => Promise<T>
}

export type UniRequestTransport = (options: UniNamespace.RequestOptions) => unknown

export interface CreateHttpRequestClientOptions {
  baseUrl: string
  timeoutMs?: number
  transport?: UniRequestTransport
}

export class HttpRequestError extends Error {
  readonly kind: HttpRequestErrorKind
  readonly statusCode?: number
  readonly code?: string
  readonly requestId?: string
  readonly response?: unknown

  constructor(options: {
    kind: HttpRequestErrorKind
    message: string
    statusCode?: number
    code?: string
    requestId?: string
    response?: unknown
  }) {
    super(options.message)
    this.name = 'HttpRequestError'
    this.kind = options.kind
    this.statusCode = options.statusCode
    this.code = options.code
    this.requestId = options.requestId
    this.response = options.response
  }
}

function defaultTransport(options: UniNamespace.RequestOptions) {
  return uni.request(options)
}

function joinRequestUrl(baseUrl: string, path: string): string {
  const normalizedBaseUrl = baseUrl.trim().replace(/\/+$/, '')
  if (!normalizedBaseUrl) {
    throw new HttpRequestError({
      kind: 'configuration',
      message: 'API base URL is not configured.',
    })
  }
  if (!path.startsWith('/') || path.startsWith('//')) {
    throw new HttpRequestError({
      kind: 'configuration',
      message: `API path must be an application-relative path: ${path}`,
    })
  }

  return `${normalizedBaseUrl}${path}`
}

export function readErrorField(data: unknown, field: 'code' | 'message' | 'requestId'): string | undefined {
  if (typeof data !== 'object' || data === null)
    return undefined

  const record = data as Record<string, unknown>
  if (typeof record[field] === 'string' && record[field].trim())
    return record[field].trim()

  const error = record.error
  if (typeof error === 'object' && error !== null) {
    const nested = (error as Record<string, unknown>)[field]
    if (typeof nested === 'string' && nested.trim())
      return nested.trim()
  }

  return undefined
}

export function createHttpRequestClient({
  baseUrl,
  timeoutMs = 10_000,
  transport = defaultTransport,
}: CreateHttpRequestClientOptions): HttpRequestClient {
  return {
    request<T>(options: HttpRequestOptions): Promise<T> {
      let url: string
      try {
        url = joinRequestUrl(baseUrl, options.path)
      }
      catch (error) {
        return Promise.reject(error)
      }

      const header: Record<string, string> = {
        Accept: 'application/json',
        ...options.headers,
      }

      if (options.body !== undefined && !header['Content-Type'])
        header['Content-Type'] = 'application/json'
      if (options.accessToken)
        header.Authorization = `Bearer ${options.accessToken}`

      return new Promise<T>((resolve, reject) => {
        const requestOptions: UniNamespace.RequestOptions = {
          url,
          method: (options.method ?? 'GET') as never,
          header,
          timeout: timeoutMs,
          dataType: 'json',
          withCredentials: options.credentials === 'include',
          success(response) {
            if (response.statusCode >= 200 && response.statusCode < 300) {
              resolve(response.data as T)
              return
            }

            const unauthorized = response.statusCode === 401
            reject(new HttpRequestError({
              kind: unauthorized ? 'unauthorized' : 'server',
              message: readErrorField(response.data, 'message')
                ?? (unauthorized ? '账户会话已失效，请重新登录。' : '服务暂时不可用，请稍后重试。'),
              statusCode: response.statusCode,
              code: readErrorField(response.data, 'code'),
              requestId: readErrorField(response.data, 'requestId'),
              response: response.data,
            }))
          },
          fail(error) {
            if (import.meta.env.DEV) {
              console.warn('[Contexta] API request failed', {
                method: options.method ?? 'GET',
                path: options.path.split(/[?#]/, 1)[0],
                errMsg: error.errMsg?.replace(/https?:\/\/\S+/gi, '[url]'),
              })
            }
            reject(new HttpRequestError({
              kind: 'network',
              message: '暂时无法连接服务，请稍后重试。',
            }))
          },
        }

        if (options.body !== undefined)
          requestOptions.data = options.body as UniNamespace.RequestOptions['data']

        transport(requestOptions)
      })
    },
  }
}

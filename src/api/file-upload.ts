import { HttpRequestError, readErrorField } from '@/api/request'

export interface HttpFileUploadOptions {
  path: string
  filePath: string
  fieldName: string
  accessToken: string
  headers?: Record<string, string>
  formData?: Record<string, string>
}

export interface HttpFileUploadClient {
  upload: (options: HttpFileUploadOptions) => Promise<unknown>
}

export type UniUploadTransport = (options: Parameters<typeof uni.uploadFile>[0]) => unknown

function joinUploadUrl(baseUrl: string, path: string): string {
  const normalizedBaseUrl = baseUrl.trim().replace(/\/+$/, '')
  if (!normalizedBaseUrl || !path.startsWith('/') || path.startsWith('//')) {
    throw new HttpRequestError({
      kind: 'configuration',
      message: '头像上传地址尚未正确配置。',
    })
  }
  return `${normalizedBaseUrl}${path}`
}

function parseUploadData(value: string): unknown {
  if (!value.trim())
    return null

  try {
    return JSON.parse(value)
  }
  catch {
    return value
  }
}

export function createHttpFileUploadClient(options: {
  baseUrl: string
  timeoutMs?: number
  transport?: UniUploadTransport
}): HttpFileUploadClient {
  const timeoutMs = options.timeoutMs ?? 10_000
  const transport = options.transport ?? (uploadOptions => uni.uploadFile(uploadOptions))

  return {
    upload(uploadOptions) {
      let url: string
      try {
        url = joinUploadUrl(options.baseUrl, uploadOptions.path)
      }
      catch (error) {
        return Promise.reject(error)
      }

      return new Promise((resolve, reject) => {
        transport({
          url,
          filePath: uploadOptions.filePath,
          name: uploadOptions.fieldName,
          timeout: timeoutMs,
          header: {
            Accept: 'application/json',
            ...uploadOptions.headers,
            Authorization: `Bearer ${uploadOptions.accessToken}`,
          },
          formData: uploadOptions.formData,
          success(result) {
            const data = parseUploadData(result.data)
            if (result.statusCode >= 200 && result.statusCode < 300) {
              resolve(data)
              return
            }

            reject(new HttpRequestError({
              kind: result.statusCode === 401 ? 'unauthorized' : 'server',
              message: result.statusCode === 401
                ? '账户会话已失效，请重新登录。'
                : '头像上传失败，请稍后重试。',
              statusCode: result.statusCode,
              code: readErrorField(data, 'code'),
              requestId: readErrorField(data, 'requestId'),
              response: data,
            }))
          },
          fail() {
            reject(new HttpRequestError({
              kind: 'network',
              message: '头像上传失败，请检查网络后重试。',
            }))
          },
        })
      })
    },
  }
}

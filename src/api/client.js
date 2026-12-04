/**
 * 后端 API 客户端：统一拼接参数、设置超时、解包 { code, data, message }。
 * code !== 0 时抛带中文 message 的 Error，页面只需 try/catch 即可。
 */

const DEFAULT_TIMEOUT_MS = 15000

/** 把参数对象转成 URLSearchParams；对象统一 JSON 序列化（规则就是 JSON 字符串）。 */
function toSearchParams(params) {
  const searchParams = new URLSearchParams()
  Object.entries(params || {}).forEach(([key, value]) => {
    if (value === undefined || value === null) {
      return
    }
    if (typeof value === 'object') {
      searchParams.set(key, JSON.stringify(value))
    } else {
      searchParams.set(key, String(value))
    }
  })
  return searchParams
}

/**
 * 发起 GET 请求，返回完整的 ApiResponse：{ code, data, message }。
 * options.headers 用于可选联网特性传自带 Token（只经请求头，不进 URL、不写日志）。
 */
export async function get(path, params = {}, options = {}) {
  const query = toSearchParams(params).toString()
  const url = query ? `${path}${path.includes('?') ? '&' : '?'}${query}` : path
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS)
  const extra = options && typeof options === 'object' ? options : {}
  const extraHeaders = extra.headers && typeof extra.headers === 'object' && !Array.isArray(extra.headers)
    ? extra.headers
    : {}

  try {
    const response = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      cache: 'no-store',
      headers: { Accept: 'application/json', ...extraHeaders },
    })

    let body = null
    try {
      body = await response.json()
    } catch (error) {
      throw new Error('服务返回的数据格式不正确，请稍后重试。')
    }

    if (!response.ok) {
      const message = body && typeof body.message === 'string' && body.message ? body.message : ''
      throw new Error(message || '请求失败，请稍后重试。')
    }
    if (!body || typeof body !== 'object' || !('code' in body)) {
      throw new Error('服务返回的数据格式不正确，请稍后重试。')
    }
    if (body.code !== 0) {
      throw new Error(body.message || '请求失败，请稍后重试。')
    }
    return body
  } catch (error) {
    if (error.name === 'AbortError') {
      throw new Error('请求超时，请稍后重试。')
    }
    if (error instanceof TypeError) {
      throw new Error('无法连接本地服务，请确认已运行 npm run dev。')
    }
    throw error
  } finally {
    clearTimeout(timer)
  }
}

/** 常用快捷方式：只取 data 字段。 */
export async function getData(path, params = {}, options = {}) {
  const response = await get(path, params, options)
  return response.data
}

const apiClient = { get, getData }
export default apiClient

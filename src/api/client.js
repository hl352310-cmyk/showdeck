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

/** 把 fetch 的各类异常统一成中文错误，保持 GET / POST 行为一致。 */
function normalizeError(error) {
  // 第三方 polyfill 或测试桩可能抛出字符串 / 对象 / null；统一成带中文 message 的 Error，
  // 否则页面读取 error.message 会得到 undefined 或直接抛 TypeError。
  if (!(error instanceof Error)) {
    return new Error('请求失败，请稍后重试。')
  }
  if (error.name === 'AbortError') {
    return new Error('请求超时，请稍后重试。')
  }
  if (error instanceof TypeError) {
    return new Error('无法连接本地服务，请确认已运行 npm run dev。')
  }
  return error
}

/** 序列化请求参数失败（循环引用、BigInt 等）时统一给中文提示。 */
function serializationError() {
  return new Error('请求参数格式不正确，请检查后重试。')
}

/** 只接受非空的中文 / 字符串消息，避免 [object Object] 或数字漏进界面。 */
function toMessage(value, fallback) {
  if (typeof value === 'string' && value.trim()) {
    return value.trim()
  }
  return fallback
}

/** 读取并解包统一响应体；HTTP 非 2xx 与 code 非 0 都直接抛中文 Error。 */
async function readResponse(response) {
  let body = null
  try {
    body = await response.json()
  } catch (error) {
    throw new Error('服务返回的数据格式不正确，请稍后重试。')
  }
  // 先判普通对象再用 in 操作符：字符串等原始值上直接使用 in 会抛 TypeError，
  // 又被 normalizeError 误报成「无法连接本地服务」，掩盖真正的数据格式问题。
  const isEnvelope = body !== null && typeof body === 'object' && !Array.isArray(body)
  if (!isEnvelope) {
    throw new Error('服务返回的数据格式不正确，请稍后重试。')
  }
  if (!response.ok) {
    throw new Error(toMessage(body.message, '请求失败，请稍后重试。'))
  }
  if (!('code' in body)) {
    throw new Error('服务返回的数据格式不正确，请稍后重试。')
  }
  if (body.code !== 0) {
    throw new Error(toMessage(body.message, '请求失败，请稍后重试。'))
  }
  return body
}

/**
 * 发起 GET 请求，返回完整的 ApiResponse：{ code, data, message }。
 * options.headers 用于可选联网特性传自带 Token（只经请求头，不进 URL、不写日志）。
 */
export async function get(path, params = {}, options = {}) {
  let query
  try {
    query = toSearchParams(params).toString()
  } catch (error) {
    throw serializationError()
  }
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
    return await readResponse(response)
  } catch (error) {
    throw normalizeError(error)
  } finally {
    clearTimeout(timer)
  }
}

/**
 * 发起 POST JSON 请求，返回完整的 ApiResponse。
 * 规则仓库拉取走此通道：仓库地址放在请求体里，不进日志、不进查询串。
 */
export async function post(path, payload = {}, options = {}) {
  // 先序列化再建计时器：序列化失败时不会有悬空的 15 秒定时器拖住进程。
  let body
  try {
    body = JSON.stringify(payload === undefined ? {} : payload)
  } catch (error) {
    throw serializationError()
  }
  if (body === undefined) {
    throw serializationError()
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS)
  const extra = options && typeof options === 'object' ? options : {}
  const extraHeaders = extra.headers && typeof extra.headers === 'object' && !Array.isArray(extra.headers)
    ? extra.headers
    : {}

  try {
    const response = await fetch(path, {
      method: 'POST',
      signal: controller.signal,
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json;charset=utf-8',
        ...extraHeaders,
      },
      body,
    })
    return await readResponse(response)
  } catch (error) {
    throw normalizeError(error)
  } finally {
    clearTimeout(timer)
  }
}

/** 常用快捷方式：GET 只取 data 字段。 */
export async function getData(path, params = {}, options = {}) {
  const response = await get(path, params, options)
  return response.data
}

/** 常用快捷方式：POST 只取 data 字段。 */
export async function postData(path, payload = {}, options = {}) {
  const response = await post(path, payload, options)
  return response.data
}

const apiClient = { get, post, getData, postData }
export default apiClient

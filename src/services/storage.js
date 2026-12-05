import { STORAGE_PREFIX } from '../models/schemas.js'

/**
 * localStorage 读写封装。
 * 统一加 drama_hub: 前缀，所有值都以 JSON 字符串保存，解析失败就回退默认值。
 */

/** 在没有浏览器环境的场景（比如单元测试）里安全地判断 localStorage 是否可用。 */
function hasLocalStorage() {
  try {
    return typeof window !== 'undefined' && Boolean(window.localStorage)
  } catch (error) {
    // 某些隐私模式下访问 localStorage 会直接抛错
    return false
  }
}

/** 给键加上统一前缀；已经带前缀的键不会重复添加。 */
export function fullKey(key) {
  if (typeof key !== 'string' || key.trim() === '') {
    throw new Error('存储键不能为空。')
  }
  return key.startsWith(STORAGE_PREFIX) ? key : `${STORAGE_PREFIX}${key}`
}

/**
 * fullKey 会拒绝空键；读写入口不能因此把异常抛给页面，
 * 统一在这里兜住并返回 null，由调用方走降级分支。
 */
function safeFullKey(key) {
  try {
    return fullKey(key)
  } catch (error) {
    return null
  }
}

/** 读取一个键；不存在或内容损坏时返回 fallback。 */
export function get(key, fallback = null) {
  if (!hasLocalStorage()) {
    return fallback
  }
  const storageKey = safeFullKey(key)
  if (storageKey === null) {
    return fallback
  }
  try {
    const raw = window.localStorage.getItem(storageKey)
    if (raw === null) {
      return fallback
    }
    return JSON.parse(raw)
  } catch (error) {
    // 数据坏了就清掉，避免每次打开都报错，也让页面能正常显示默认值
    console.warn(`本地数据读取失败，已忽略该键：${storageKey}`, error)
    try {
      window.localStorage.removeItem(storageKey)
    } catch (removeError) {
      // 清不掉就算了，不能影响主流程
    }
    return fallback
  }
}

/** 写入一个键；JSON 序列化失败或空间不足时返回 false，不抛给页面。 */
export function set(key, value) {
  if (!hasLocalStorage()) {
    return false
  }
  const storageKey = safeFullKey(key)
  if (storageKey === null) {
    return false
  }
  try {
    const json = JSON.stringify(value === undefined ? null : value)
    window.localStorage.setItem(storageKey, json)
    return true
  } catch (error) {
    console.warn(`本地数据保存失败：${storageKey}`, error)
    return false
  }
}

/** 删除一个键。 */
export function remove(key) {
  if (!hasLocalStorage()) {
    return false
  }
  const storageKey = safeFullKey(key)
  if (storageKey === null) {
    return false
  }
  try {
    window.localStorage.removeItem(storageKey)
    return true
  } catch (error) {
    console.warn(`本地数据删除失败：${storageKey}`, error)
    return false
  }
}

const storage = { get, set, remove }
export default storage

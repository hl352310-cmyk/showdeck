import storage from './storage.js'
import { createDefaultSettings, STORAGE_KEYS } from '../models/schemas.js'

/**
 * 应用设置服务：只读写本地 drama_hub:settings。
 * 目前提供「记住播放进度」开关（T3 验收需要）和主题切换。
 */

/** 用默认值补齐缺字段，并纠正类型，避免脏数据把页面带崩。 */
function normalize(raw) {
  const defaults = createDefaultSettings()
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return defaults
  }
  return {
    rememberProgress:
      typeof raw.rememberProgress === 'boolean' ? raw.rememberProgress : defaults.rememberProgress,
    showDisclaimer:
      typeof raw.showDisclaimer === 'boolean' ? raw.showDisclaimer : defaults.showDisclaimer,
    theme: raw.theme === 'light' || raw.theme === 'dark' ? raw.theme : defaults.theme,
  }
}

/** 读取全部设置，永远返回完整对象。 */
export function getSettings() {
  return normalize(storage.get(STORAGE_KEYS.SETTINGS, null))
}

/** 局部更新设置并立即写盘；写盘失败时抛中文错误由页面提示。 */
export function updateSettings(patch) {
  const extra = patch !== null && typeof patch === 'object' && !Array.isArray(patch) ? patch : {}
  const next = normalize({ ...getSettings(), ...extra })
  if (!storage.set(STORAGE_KEYS.SETTINGS, next)) {
    throw new Error('设置保存失败，请检查浏览器存储设置后重试。')
  }
  return next
}

/** 是否记住播放进度：关闭时进度服务不写盘、不续看。 */
export function isRememberProgress() {
  return getSettings().rememberProgress
}

const settingsService = { getSettings, updateSettings, isRememberProgress }
export default settingsService

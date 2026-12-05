import storage from './storage.js'
import { createDefaultMetadataSettings, createDefaultSettings, STORAGE_KEYS } from '../models/schemas.js'

/**
 * 应用设置服务：只读写本地 drama_hub:settings。
 * 目前提供「记住播放进度」开关（T3 验收需要）、主题切换与首次引导标记。
 */

// 存储完全不可用时（隐私模式等）只在本会话记住引导已完成，避免反复弹窗；刷新后仍会回到默认行为
let sessionOnboardingDone = false

/** 补齐 metadata 字段：老数据没有它时返回空 Token，适配升级安装。 */
function normalizeMetadata(raw) {
  const defaults = createDefaultMetadataSettings()
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return defaults
  }
  return { token: typeof raw.token === 'string' ? raw.token : defaults.token }
}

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
    onboardingCompleted:
      typeof raw.onboardingCompleted === 'boolean'
        ? raw.onboardingCompleted
        : defaults.onboardingCompleted,
    theme: raw.theme === 'light' || raw.theme === 'dark' ? raw.theme : defaults.theme,
    metadata: normalizeMetadata(raw.metadata),
  }
}

/**
 * 判断本机是否已有用户数据。只要规则/进度/历史/追剧任一项非空，就视为老用户。
 * 读取损坏的键时 storage 会自动清理并回退，这里按「没有数据」处理。
 */
function hasLocalData() {
  const keys = [
    STORAGE_KEYS.RULES,
    STORAGE_KEYS.PROGRESS,
    STORAGE_KEYS.HISTORY,
    STORAGE_KEYS.FOLLOWING,
    STORAGE_KEYS.CALENDAR,
  ]
  return keys.some((key) => {
    const value = storage.get(key, null)
    if (value === null || value === undefined) {
      return false
    }
    if (Array.isArray(value)) {
      return value.length > 0
    }
    if (typeof value === 'object') {
      return Object.keys(value).length > 0
    }
    return true
  })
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

/**
 * 是否需要展示首次启动引导。
 * 新用户（没有任何本地数据）展示一次；老用户或已完成引导的用户不再打扰。
 */
export function shouldShowOnboarding() {
  if (sessionOnboardingDone) {
    return false
  }
  const raw = storage.get(STORAGE_KEYS.SETTINGS, null)
  if (raw !== null && raw !== undefined) {
    /*
     * 只要有可解析的设置键，就说明用户用过应用（升级安装或已走过引导）。
     * 老版本写坏成数组 / 字符串时 getSettings 会回退默认值，但仍不应再次打断用户。
     */
    return false
  }
  return !hasLocalData()
}

/** 标记首次启动引导已完成；写盘失败抛中文错误，但本会话内不再重复引导。 */
export function completeOnboarding() {
  sessionOnboardingDone = true
  return updateSettings({ onboardingCompleted: true })
}

/** 可选联网：读取用户自带的 TMDB Token；没有时返回空字符串。 */
export function getMetadataToken() {
  return getSettings().metadata.token || ''
}

/** 是否已配置 Token；未配置时所有联网功能都应安静降级。 */
export function hasMetadataToken() {
  return getMetadataToken().trim().length > 0
}

/**
 * 保存 / 更新 Token（只写 drama_hub:settings.metadata.token）。
 * 仅做长度校验，不打印、不回显，写盘失败仍抛中文错误由页面提示。
 */
export function setMetadataToken(token) {
  const value = typeof token === 'string' ? token.trim() : ''
  if (value.length > 512) {
    throw new Error('Token 长度异常，请检查后重新填写。')
  }
  return updateSettings({ metadata: { token: value } })
}

/** 清除 Token，应用恢复完全离线。 */
export function clearMetadataToken() {
  return setMetadataToken('')
}

const settingsService = {
  getSettings,
  updateSettings,
  isRememberProgress,
  shouldShowOnboarding,
  completeOnboarding,
  getMetadataToken,
  hasMetadataToken,
  setMetadataToken,
  clearMetadataToken,
}
export default settingsService

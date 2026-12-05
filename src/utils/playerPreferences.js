/**
 * 播放器偏好：音量、静音与倍速。
 *
 * 播放器切集时是按 progressKey 重新挂载的，若只放在组件 state 里，
 * 用户调好的音量 / 倍速会在下一集突然跳回默认值。这里统一在本地保存，
 * 读到的任何坏数据都回退默认值，不影响播放主流程。
 */
import storage from '../services/storage.js'
import { clampVolume } from './playerVolume.js'

/** 倍速档位，按数组顺序循环，供播放器与偏好校验共用。 */
export const PLAYER_SPEEDS = [0.75, 1, 1.25, 1.5, 2]

export const DEFAULT_PLAYER_PREFERENCES = {
  volume: 1,
  muted: false,
  speedIndex: 1,
}

const STORAGE_KEY = 'player-preferences'

/** 把本地数据收敛成合法偏好；越界 / 脏数据一律回退默认。 */
export function normalizePlayerPreferences(raw) {
  const source = raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const speed = Number(source.speedIndex)
  const speedIndex = Number.isInteger(speed) && speed >= 0 && speed < PLAYER_SPEEDS.length
    ? speed
    : DEFAULT_PLAYER_PREFERENCES.speedIndex
  return {
    volume: source.volume === undefined
      ? DEFAULT_PLAYER_PREFERENCES.volume
      : clampVolume(source.volume),
    muted: typeof source.muted === 'boolean' ? source.muted : DEFAULT_PLAYER_PREFERENCES.muted,
    speedIndex,
  }
}

/** 读取偏好；存储不可用或内容损坏时返回默认值。 */
export function readPlayerPreferences() {
  return normalizePlayerPreferences(storage.get(STORAGE_KEY, DEFAULT_PLAYER_PREFERENCES))
}

/** 保存偏好；存储不可用时安静失败，本次播放仍按当前 state 生效。 */
export function savePlayerPreferences(preferences) {
  return storage.set(STORAGE_KEY, normalizePlayerPreferences(preferences))
}

const playerPreferences = {
  PLAYER_SPEEDS,
  DEFAULT_PLAYER_PREFERENCES,
  normalizePlayerPreferences,
  readPlayerPreferences,
  savePlayerPreferences,
}
export default playerPreferences

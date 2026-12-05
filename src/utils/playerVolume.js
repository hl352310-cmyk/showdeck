/**
 * 播放器音量状态纯函数：把「音量滑块 / 快捷键 / 静音」三条入口统一到同一规则。
 * 修复「拖到 0 后按音量加或点取消静音仍然没声音」的问题。
 */

/** 取消静音时若音量本来就是 0，恢复到一个可听见的默认值。 */
export const DEFAULT_RESTORE_VOLUME = 0.6

/** 钳制到 0–1 并保留一位小数，避免浮点误差累积。 */
export function clampVolume(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) {
    return 0
  }
  return Math.max(0, Math.min(1, Math.round(number * 10) / 10))
}

/** 滑块输入：归零即静音，调高即取消静音。 */
export function resolveVolumeInput(value) {
  const volume = clampVolume(value)
  return { volume, muted: volume === 0 }
}

/**
 * 键盘音量加减：从静音 / 零音量上调时自动取消静音；
 * 下调到 0 时同步进入静音，保证图标与声音一致。
 */
export function resolveVolumeDelta(volume, muted, delta) {
  const current = clampVolume(volume)
  const step = Number(delta)
  if (!Number.isFinite(step) || step === 0) {
    return { volume: current, muted: Boolean(muted) }
  }
  const next = clampVolume(current + step)
  if (next === 0) {
    return { volume: 0, muted: true }
  }
  if (next > current) {
    return { volume: next, muted: false }
  }
  return { volume: next, muted: Boolean(muted) && current > 0 }
}

/** 静音开关：零音量时取消静音要恢复可听见的音量，否则按钮看似生效却无声。 */
export function resolveMuteToggle(volume, muted) {
  const current = clampVolume(volume)
  if (muted || current === 0) {
    return { volume: current > 0 ? current : DEFAULT_RESTORE_VOLUME, muted: false }
  }
  return { volume: current, muted: true }
}

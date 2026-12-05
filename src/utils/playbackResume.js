/**
 * 续看位置还原（纯函数）。播放器在 metadata 阶段才能拿到真实时长，
 * 这里把各种脏数据 / 边界统一收敛成一个可 seek 的秒数，0 表示从头播放。
 */

/**
 * @param {object|number|string} saved 已保存的进度对象或秒数
 * @param {number} totalSeconds 视频总时长；0 / Infinity 表示浏览器尚未给出有效时长
 * @returns {number} 非负整数秒；不该续看时返回 0
 */
export function resolveResumePosition(saved, totalSeconds) {
  const raw = saved && typeof saved === 'object' && !Array.isArray(saved) ? saved.positionSeconds : saved
  const value = Number(raw)
  if (!Number.isFinite(value) || value <= 0) {
    return 0
  }
  const total = Number(totalSeconds)
  // 时长未知（直播流或浏览器暂时拿不到）时，仍按已记录的秒数续看。
  if (!Number.isFinite(total) || total <= 0) {
    return Math.floor(value)
  }
  const position = Math.min(Math.floor(value), Math.floor(total))
  // 片尾 5 秒内视为已看完， next time 从第 0 秒开始，避免「继续观看」一进去就结束。
  if (position >= Math.floor(total) - 5) {
    return 0
  }
  return position
}

const playbackResume = { resolveResumePosition }
export default playbackResume

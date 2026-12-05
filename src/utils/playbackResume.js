/**
 * 续看位置还原（纯函数）。播放器在 metadata 阶段才能拿到真实时长，
 * 这里把各种脏数据 / 边界统一收敛成一个可 seek 的秒数，0 表示从头播放。
 */
import { formatTime } from './format.js'

/** 本地进度被写坏时可能出现几十亿秒；超过一天的记录直接视为无效。 */
export const MAX_RESUME_SECONDS = 24 * 60 * 60

/**
 * @param {object|number|string} saved 已保存的进度对象或秒数
 * @param {number} totalSeconds 视频总时长；0 / Infinity 表示浏览器尚未给出有效时长
 * @returns {number} 非负整数秒；不该续看时返回 0
 */
export function resolveResumePosition(saved, totalSeconds) {
  const raw = saved && typeof saved === 'object' && !Array.isArray(saved) ? saved.positionSeconds : saved
  const value = Number(raw)
  if (!Number.isFinite(value) || value <= 0 || value >= MAX_RESUME_SECONDS) {
    return 0
  }
  const total = Number(totalSeconds)
  // 时长未知（直播流或浏览器暂时拿不到）时，仍按已记录的秒数续看。
  if (!Number.isFinite(total) || total <= 0) {
    return Math.floor(value)
  }
  const position = Math.min(Math.floor(value), Math.floor(total))
  // 片尾 5 秒内视为已看完，下次从第 0 秒开始，避免「继续观看」一进去就结束。
  // 总长不足 5 秒的短片若仍用 5 秒窗口，任何进度都会被误判成片尾；
  // 这类片段只在最后一秒视为看完，前面的进度仍能正常续看。
  const wholeSeconds = Math.floor(total)
  const endingThreshold = wholeSeconds >= 5 ? wholeSeconds - 5 : Math.max(1, wholeSeconds - 1)
  if (position >= endingThreshold) {
    return 0
  }
  return position
}

/**
 * 生成续看提示：旧文案「第 0 分钟」在不足一分钟时很别扭，
 * 这里按 mm:ss / h:mm:ss 说清具体时间点；0 秒不提示。
 */
export function buildResumeNotice(seconds) {
  const value = Number(seconds)
  if (!Number.isFinite(value) || value <= 0) {
    return ''
  }
  return `已从 ${formatTime(Math.floor(value))} 继续播放。`
}

const playbackResume = { resolveResumePosition, buildResumeNotice }
export default playbackResume

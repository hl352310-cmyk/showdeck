/** 展示层共用的时间 / 剧集标签格式化工具。 */

/** 秒数格式化成 mm:ss；超过 1 小时用 h:mm:ss。 */
export function formatTime(seconds) {
  const value = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0
  const hours = Math.floor(value / 3600)
  const minutes = Math.floor((value % 3600) / 60)
  const secs = value % 60
  const pad = (num) => String(num).padStart(2, '0')
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(secs)}` : `${pad(minutes)}:${pad(secs)}`
}

/** 季 / 集标签，如 S1 E3。 */
export function formatEpisodeLabel(season, episode) {
  return `S${Math.max(0, Math.floor(Number(season) || 0))}E${Math.max(0, Math.floor(Number(episode) || 0))}`
}

/** 百分比，永远落在 0–100。 */
export function formatPercent(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) {
    return 0
  }
  return Math.max(0, Math.min(100, Math.round(number)))
}

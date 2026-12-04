/** 无障碍文案生成工具：把剧集信息拼成一段可朗读的中文名称。 */
import { formatEpisodeLabel, formatPercent } from './format.js'

/** 判断是否为可读取的普通对象（排除 null 与数组）。 */
function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * 生成剧集卡片的完整读屏名称，避免 aria-label 只有剧名导致消歧信息被覆盖。
 * 依次包含：剧名、年份、地区、版本、季集、观看进度；缺失字段自动省略。
 *
 * @param {object} drama 剧集数据
 * @param {object} progress 观看进度数据，可为空
 * @returns {string} 中文可读名称
 */
export function buildDramaCardLabel(drama, progress) {
  const safeDrama = isPlainObject(drama) ? drama : {}
  const parts = []

  const title = typeof safeDrama.title === 'string' ? safeDrama.title.trim() : ''
  parts.push(`查看《${title || '未命名剧集'}》详情`)

  const year = Number(safeDrama.year)
  if (Number.isFinite(year) && year > 0) {
    parts.push(`${Math.floor(year)} 年`)
  }
  if (typeof safeDrama.region === 'string' && safeDrama.region.trim()) {
    parts.push(safeDrama.region.trim())
  }
  if (typeof safeDrama.version === 'string' && safeDrama.version.trim()) {
    parts.push(safeDrama.version.trim())
  }

  const safeProgress = isPlainObject(progress) ? progress : null
  if (safeProgress) {
    const season = Number(safeProgress.season)
    const episode = Number(safeProgress.episode)
    const hasSeason = Number.isFinite(season) && season > 0
    const hasEpisode = Number.isFinite(episode) && episode > 0
    if (hasSeason || hasEpisode) {
      parts.push(formatEpisodeLabel(season, episode))
    }

    if (safeProgress.completed) {
      parts.push('已看完')
    } else {
      const percent = formatPercent(safeProgress.percent)
      if (percent > 0) {
        parts.push(`已观看 ${percent}%`)
      }
    }
  }

  return parts.join('，')
}

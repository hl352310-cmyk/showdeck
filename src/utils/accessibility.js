/** 无障碍文案生成工具：把剧集信息拼成一段可朗读的中文名称。 */
import { formatEpisodeLabel, formatPercent, formatTime } from './format.js'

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
  /*
   * 多来源卡片视觉上有「N 个来源」角标；读屏名称也要带上，否则用户不知道可切换来源。
   * 角标由 sources 数组长度决定，读屏优先用同一数据源；只有没带 sources 的旧缓存
   * 才退回 sourceCount，避免视觉与读屏报出不同数量。
   */
  const sources = safeDrama.sources
  const sourceCount = Number(safeDrama.sourceCount)
  const reportedCount = Array.isArray(sources)
    ? sources.length
    : Number.isInteger(sourceCount) && sourceCount > 1 ? sourceCount : 0
  if (reportedCount > 1) {
    parts.push(`${reportedCount} 个来源`)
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

/**
 * 把搜索降级 / 部分失败的中文提示合成一句读屏播报。
 * 视觉上多条 warning 分行显示，读屏时合并成一句，避免逐条打断用户。
 */
export function buildSearchWarningAnnouncement(warnings, degraded = false) {
  const parts = (Array.isArray(warnings) ? warnings : [])
    .filter((item) => typeof item === 'string' && item.trim())
    .map((item) => item.trim())
  if (parts.length === 0) {
    return degraded ? '搜索未完成，已保留上次结果，请稍后重试。' : ''
  }
  const details = parts.join('；')
  return degraded
    ? `搜索未完成，已保留上次结果，请稍后重试。${details}`
    : `部分规则没有返回结果：${details}`
}

/**
 * 搜索结束后只播报一句：结果数 + 降级原因合并。
 * 同一个 polite live region 连续写两次时前一句会被覆盖，因此必须在源头合成。
 */
export function buildSearchAnnouncement({ count = 0, warnings = [], degraded = false } = {}) {
  const warningText = buildSearchWarningAnnouncement(warnings, degraded)
  // 整体失败时保留的是旧结果，播报旧数量会误导用户。
  if (degraded) {
    return warningText
  }
  const countText = Number(count) > 0 ? `找到 ${Number(count)} 部剧。` : '没有找到相关剧集。'
  return warningText ? `${countText}${warningText}` : countText
}

/**
 * 生成「继续观看」卡片的完整读屏名称。
 * 依次包含：剧名、季集、已看完/观看时间点、进度百分比；缺失字段自动省略。
 * 与 buildDramaCardLabel 的区别：这里强调「继续」动作与观看时间点，便于读屏用户定位续看位置。
 *
 * @param {object} entry 最近观看记录，含 title / season / episode / positionSeconds / durationSeconds / percent / completed
 * @returns {string} 中文可读名称
 */
export function buildContinueCardLabel(entry) {
  const safeEntry = isPlainObject(entry) ? entry : {}
  const title = typeof safeEntry.title === 'string' ? safeEntry.title.trim() : ''
  const parts = [`继续观看《${title || '未命名剧集'}》`]

  const season = Number(safeEntry.season)
  const episode = Number(safeEntry.episode)
  if ((Number.isFinite(season) && season > 0) || (Number.isFinite(episode) && episode > 0)) {
    parts.push(formatEpisodeLabel(season, episode))
  }

  if (safeEntry.completed) {
    parts.push('已看完')
  } else {
    const position = Number(safeEntry.positionSeconds)
    const duration = Number(safeEntry.durationSeconds)
    if (Number.isFinite(position) && position > 0) {
      const at = `看到 ${formatTime(position)}`
      parts.push(Number.isFinite(duration) && duration > 0 ? `${at} / ${formatTime(duration)}` : at)
    }
    const percent = formatPercent(safeEntry.percent)
    if (percent > 0) {
      parts.push(`已观看 ${percent}%`)
    }
  }

  return parts.join('，')
}

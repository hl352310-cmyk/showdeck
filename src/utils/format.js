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

/**
 * 季 / 集序号：非有限值（Infinity、坏字符串）一律归零。
 * 规则字段里偶尔会出现 Infinity 这类脏数据，直接拼进标签会得到「SInfinityE3」，
 * 卡片与读屏都会念出荒谬的季号。
 */
function toEpisodeIndex(value) {
  const number = Number(value)
  return Number.isFinite(number) ? Math.max(0, Math.floor(number)) : 0
}

/** 季 / 集标签，如 S1 E3。 */
export function formatEpisodeLabel(season, episode) {
  return `S${toEpisodeIndex(season)}E${toEpisodeIndex(episode)}`
}

/** 百分比，永远落在 0–100。 */
export function formatPercent(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) {
    return 0
  }
  return Math.max(0, Math.min(100, Math.round(number)))
}

/**
 * 元数据标签去重：过滤空值与非字符串，按首次出现顺序保留唯一值。
 * 年份 / 地区 / 版本拼成的数组若含相同文本，React 的 key 会重复并产生 console 警告。
 *
 * @param {Array} items 原始标签数组
 * @returns {string[]} 去重后的新数组
 */
export function dedupeMeta(items) {
  if (!Array.isArray(items)) {
    return []
  }
  const seen = new Set()
  const result = []
  items.forEach((item) => {
    // 规则字段常带首尾空白：先裁剪再去重，否则「美国」与「 美国 」会渲染成两个相同标签。
    const text = typeof item === 'string' ? item.trim() : ''
    if (text === '' || seen.has(text)) {
      return
    }
    seen.add(text)
    result.push(text)
  })
  return result
}

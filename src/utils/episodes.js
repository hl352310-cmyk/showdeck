/** 季 / 集结构的共用小工具。 */

/**
 * 把季号 / 集号归一成数字：URL 参数、sessionStorage 恢复的进度里常是字符串，
 * 直接与规则解析出的数字用 === 比较会失配，导致误回退到第一季或第一集。
 * 非法值返回 null，不参与匹配。
 */
function normalizeIndex(value) {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

/**
 * 读取一季的分集列表，永远返回数组。
 * 追剧档案 / 搜索缓存里可能留有旧版本写坏的数据（episodes 是字符串或对象），
 * 详情页直接用 .length / .map 会让整页白屏；这里在展示层统一兜底。
 */
export function getSeasonEpisodes(season) {
  if (!season || typeof season !== 'object' || !Array.isArray(season.episodes)) {
    return []
  }
  return season.episodes.filter((item) => item !== null && typeof item === 'object' && !Array.isArray(item))
}

/** 数据项与期望序号是否一致（两侧都归一后再比较）。 */
function matchesIndex(item, expected) {
  const actual = normalizeIndex(item && item.index)
  return actual !== null && expected !== null && actual === expected
}

/**
 * 从季列表中找到指定季；URL / 进度里的季号常是字符串，必须归一后再比较。
 * 找不到时返回 null，由调用方决定是否退回第一季。
 */
export function findSeason(seasons, season) {
  if (!Array.isArray(seasons)) {
    return null
  }
  const wanted = normalizeIndex(season)
  return seasons.find((item) => matchesIndex(item, wanted)) || null
}

/** 从季列表中找到指定季的指定集；季号找不到时退回第一季。 */
export function findEpisode(seasons, season, episode) {
  if (!Array.isArray(seasons) || seasons.length === 0) {
    return null
  }
  const wantedSeason = normalizeIndex(season)
  const wantedEpisode = normalizeIndex(episode)
  const target = seasons.find((item) => matchesIndex(item, wantedSeason)) || seasons[0]
  if (!target || !Array.isArray(target.episodes)) {
    return null
  }
  return target.episodes.find((item) => matchesIndex(item, wantedEpisode)) || null
}

/**
 * 把所有季的分集拍平，方便播放器跨季切换上一集 / 下一集。
 *
 * 规则站点返回的分集顺序并不稳定（常见倒序或穿插重复），直接按原始顺序拍平会让
 * 「下一集」跳回旧集。这里按季号、集号升序排列，并按「季号 + 集号」去掉重复项，
 * 保证跨集导航始终单调向前；没有集号的异常项保留在末尾，不会被误删。
 */
export function flattenEpisodes(seasons) {
  const list = []
  if (!Array.isArray(seasons)) {
    return list
  }
  const seen = new Set()
  seasons.forEach((season) => {
    if (!season || !Array.isArray(season.episodes)) {
      return
    }
    const seasonNumber = normalizeIndex(season.index) || 1
    season.episodes.forEach((episode) => {
      if (!episode) {
        return
      }
      const episodeIndex = normalizeIndex(episode.index)
      const key = episodeIndex === null
        ? `s${seasonNumber}:other${list.length}`
        : `s${seasonNumber}:e${episodeIndex}`
      if (seen.has(key)) {
        return
      }
      seen.add(key)
      list.push({
        ...episode,
        ...(episodeIndex === null ? {} : { index: episodeIndex }),
        season: seasonNumber,
      })
    })
  })
  return list.sort((left, right) => {
    const seasonDiff = left.season - right.season
    if (seasonDiff !== 0) {
      return seasonDiff
    }
    return (normalizeIndex(left.index) ?? Number.MAX_SAFE_INTEGER) -
      (normalizeIndex(right.index) ?? Number.MAX_SAFE_INTEGER)
  })
}

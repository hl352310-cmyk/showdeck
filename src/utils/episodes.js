/** 季 / 集结构的共用小工具。 */

/** 从季列表中找到指定季的指定集；季号找不到时退回第一季。 */
export function findEpisode(seasons, season, episode) {
  if (!Array.isArray(seasons) || seasons.length === 0) {
    return null
  }
  const target = seasons.find((item) => item && item.index === season) || seasons[0]
  if (!target || !Array.isArray(target.episodes)) {
    return null
  }
  return target.episodes.find((item) => item && item.index === episode) || null
}

/** 把所有季的分集拍平，方便播放器跨季切换上一集 / 下一集。 */
export function flattenEpisodes(seasons) {
  const list = []
  if (!Array.isArray(seasons)) {
    return list
  }
  seasons.forEach((season) => {
    if (!season || !Array.isArray(season.episodes)) {
      return
    }
    season.episodes.forEach((episode) => {
      if (episode) {
        list.push({ ...episode, season: season.index || 1 })
      }
    })
  })
  return list
}

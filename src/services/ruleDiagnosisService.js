/**
 * 规则体检服务（新手首用闭环）。
 *
 * 只在用户主动点击「开始体检」后调用：用一条规则和一个测试关键词，依次走通
 * 搜索页 → 详情页 → 播放地址三段，输出纯数据结论，不修改规则、不写存储、
 * 不保存关键词或页面内容。所有网络异常都转成中文结论，不向调用方抛出。
 *
 * 返回结构：
 *   { stage, ok, title, detail, fixHint, fixTarget, stages }
 * 顶层就是最后一段的结论（全部通过时为 done）；stages 是逐段结论数组，
 * 每一项都严格是 { stage, ok, title, detail, fixHint, fixTarget }。
 */

import { getData as defaultGetData } from '../api/client.js'
import { getSeasonEpisodes } from '../utils/episodes.js'
import {
  RULE_HEALTH_DETAIL_EMPTY_DETAIL,
  RULE_HEALTH_DETAIL_EMPTY_HINT,
  RULE_HEALTH_DETAIL_NO_LINK_DETAIL,
  RULE_HEALTH_DETAIL_PARSED,
  RULE_HEALTH_DETAIL_NO_LINK_HINT,
  RULE_HEALTH_DONE_DETAIL,
  RULE_HEALTH_ERROR_TEXT,
  RULE_HEALTH_NO_FIX_TARGET,
  RULE_HEALTH_KEYWORD_FIX_HINT,
  RULE_HEALTH_KEYWORD_REQUIRED,
  RULE_HEALTH_PLACEHOLDER_DETAIL,
  RULE_HEALTH_PLACEHOLDER_HINT,
  RULE_HEALTH_PLAY_FOUND,
  RULE_HEALTH_PLAY_NO_LINK_DETAIL,
  RULE_HEALTH_PLAY_NO_LINK_HINT,
  RULE_HEALTH_PLAY_VIDEO_EMPTY_HINT,
  RULE_HEALTH_SEARCH_EMPTY_DETAIL,
  RULE_HEALTH_SEARCH_HIT,
  RULE_HEALTH_SEARCH_EMPTY_HINT,
  RULE_HEALTH_TITLES,
  RULE_HEALTH_UNKNOWN_DETAIL,
} from '../models/schemas.js'

/** 是否包含中文字符；用于过滤可能混入界面的英文底层报错。 */
function hasChinese(text) {
  return typeof text === 'string' && /\p{Script=Han}/u.test(text)
}

/** 取一段可读的中文错误文案，非中文或空消息一律退回兜底文案。 */
function chineseMessage(error, fallback) {
  const raw = error && typeof error.message === 'string' ? error.message.trim() : ''
  return hasChinese(raw) ? raw : fallback
}

/** 按现有 API 客户端 / 后端的中文报错归类，返回固定中文的错误模板。 */
export function classifyError(error) {
  const raw = typeof error === 'string' ? error : error && error.message ? error.message : ''
  const text = String(raw)
  if (/超时|abort|timeout/i.test(text)) {
    return RULE_HEALTH_ERROR_TEXT.timeout
  }
  if (/无法连接本地服务|failed to fetch|network/i.test(text)) {
    return RULE_HEALTH_ERROR_TEXT.offline
  }
  if (/安全|内网|本机|回环|环回|ip 地址|格式不正确|http\(s\)/i.test(text)) {
    return RULE_HEALTH_ERROR_TEXT.unsafe
  }
  if (/选择器|selector/i.test(text)) {
    return RULE_HEALTH_ERROR_TEXT.selector
  }
  if (/页面内容为空|没有解析到|没有找到可播放|无法解析/.test(text)) {
    return RULE_HEALTH_ERROR_TEXT.emptyPage
  }
  return RULE_HEALTH_ERROR_TEXT.generic
}

/** 每段的建议修改字段；没有明确字段时留空，避免误导用户。 */
export function resolveFixTarget(stage) {
  if (stage === 'search') {
    return 'siteUrl'
  }
  if (stage === 'detail') {
    return 'selectors.detail.episodes'
  }
  if (stage === 'play') {
    return 'selectors.play.videoSrc'
  }
  return ''
}

/**
 * 构造一条标准结论。所有字段都有默认值，调用方只需给必要信息。
 * @param {'search'|'detail'|'play'|'done'} stage 阶段
 * @param {boolean} ok 是否通过
 * @param {string} detail 中文结论
 * @param {{fixHint?: string, fixTarget?: string}} [options] 失败时的补充信息
 * @returns {{stage: string, ok: boolean, title: string, detail: string, fixHint: string, fixTarget: string}}
 */
export function buildConclusion(stage, ok, detail, options = {}) {
  const extra = options && typeof options === 'object' ? options : {}
  return {
    stage,
    ok: Boolean(ok),
    title: RULE_HEALTH_TITLES[stage] || RULE_HEALTH_TITLES.search,
    detail: chineseMessage({ message: detail }, RULE_HEALTH_UNKNOWN_DETAIL),
    fixHint: typeof extra.fixHint === 'string' ? extra.fixHint : '',
    fixTarget: typeof extra.fixTarget === 'string' ? extra.fixTarget : '',
  }
}

/** 判断 siteUrl 是否仍是内置模板使用的占位域名（含其子域）。 */
export function isPlaceholderSiteUrl(siteUrl) {
  if (typeof siteUrl !== 'string' || siteUrl.trim() === '') {
    return false
  }
  const text = siteUrl.trim()
  try {
    const hostname = new URL(text).hostname.toLowerCase()
    return hostname === 'example.com' || hostname.endsWith('.example.com')
  } catch (error) {
    return /example\.com/i.test(text)
  }
}

/** 搜索阶段结论：命中数量或空结果定位。 */
export function buildSearchConclusion(count) {
  const size = Number.isInteger(count) && count > 0 ? count : 0
  if (size === 0) {
    return buildConclusion('search', false, RULE_HEALTH_SEARCH_EMPTY_DETAIL, {
      fixHint: RULE_HEALTH_SEARCH_EMPTY_HINT,
      fixTarget: 'selectors.search.list',
    })
  }
  return buildConclusion('search', true, RULE_HEALTH_SEARCH_HIT(size))
}

/** 详情阶段结论：季 / 集数量，空结果给出定位建议。 */
export function buildDetailConclusion(seasons) {
  const list = Array.isArray(seasons) ? seasons : []
  // 只用能展示的分集计数：解析器偶尔会把 null / 字符串塞进 episodes，
  // 旧口径会把这些脏项算成「解析成功」，用户按提示去播放却发现一集都点不开。
  const episodeCount = list.reduce(
    (total, season) => total + getSeasonEpisodes(season).length,
    0,
  )
  if (list.length === 0 || episodeCount === 0) {
    return buildConclusion('detail', false, RULE_HEALTH_DETAIL_EMPTY_DETAIL, {
      fixHint: RULE_HEALTH_DETAIL_EMPTY_HINT,
      fixTarget: 'selectors.detail.episodes',
    })
  }
  return buildConclusion('detail', true, RULE_HEALTH_DETAIL_PARSED(list.length, episodeCount))
}

/** 播放阶段结论：只说明是否拿到地址，不回显地址内容。 */
export function buildPlayConclusion(playUrl) {
  const text = typeof playUrl === 'string' ? playUrl.trim() : ''
  if (!text) {
    return buildConclusion('play', false, RULE_HEALTH_PLAY_NO_LINK_DETAIL, {
      fixHint: RULE_HEALTH_PLAY_VIDEO_EMPTY_HINT,
      fixTarget: 'selectors.play.videoSrc',
    })
  }
  return buildConclusion('play', true, RULE_HEALTH_PLAY_FOUND)
}

/** 把任意异常转成该阶段的中文失败结论。 */
export function buildErrorConclusion(stage, error) {
  const template = classifyError(error)
  const fallback = template.detail
  const detail = chineseMessage(error, fallback)
  let hint = template.hint
  let target = template.target || resolveFixTarget(stage)

  // 解析器抛出的「没有解析到任何分集」等信息按阶段给出更具体的定位建议。
  if (stage === 'detail' && /没有解析到/.test(detail)) {
    hint = RULE_HEALTH_DETAIL_EMPTY_HINT
    target = 'selectors.detail.episodes'
  }
  if (stage === 'play' && /没有找到可播放|没有解析到/.test(detail)) {
    hint = RULE_HEALTH_PLAY_VIDEO_EMPTY_HINT
    target = 'selectors.play.videoSrc'
  }
  if (!target) {
    hint = `${hint} ${RULE_HEALTH_NO_FIX_TARGET}`.trim()
  }
  return buildConclusion(stage, false, detail, { fixHint: hint, fixTarget: target })
}

/** 汇总逐段结论：全通过时在顶层给出 done 结论，失败时给出最后一段结论。 */
export function finalizeDiagnosis(stages) {
  const list = Array.isArray(stages) ? stages : []
  const ok = list.length === 3 && list.every((item) => item && item.ok === true)
  const last = list.length > 0 ? list[list.length - 1] : null
  const top = ok
    ? buildConclusion('done', true, RULE_HEALTH_DONE_DETAIL)
    : last || buildConclusion('search', false, RULE_HEALTH_ERROR_TEXT.generic.detail, {
        fixHint: RULE_HEALTH_ERROR_TEXT.generic.hint,
        fixTarget: '',
      })
  return { ...top, stages: list }
}

/**
 * 创建可注入 API 的体检服务，便于离线测试；默认使用现有 apiClient。
 * @param {{getData?: Function}} [api] 可选 API 适配器
 */
export function createRuleDiagnosisService(api = {}) {
  const adapter = api && typeof api.getData === 'function' ? api : { getData: defaultGetData }
  let requestToken = 0

  /**
   * 跑一次体检。重复调用时只有最后一次的结果会返回，先前的调用返回 null。
   * 任何异常都在内部转成中文结论。
   * @param {object} rule 单条规则
   * @param {string} keyword 用户输入的测试关键词
   * @returns {Promise<object|null>} 顶层结论（含 stages）或过期标记 null
   */
  async function diagnose(rule, keyword) {
    const token = requestToken + 1
    requestToken = token
    const stale = () => token !== requestToken

    try {
      const key = typeof keyword === 'string' ? keyword.trim() : ''
      if (!key) {
        return finalizeDiagnosis([
          buildConclusion('search', false, RULE_HEALTH_KEYWORD_REQUIRED, {
            fixHint: RULE_HEALTH_KEYWORD_FIX_HINT,
            fixTarget: '',
          }),
        ])
      }

      // 占位域名直接拦截：不发任何网络请求，避免在用户不知情时访问 example.com。
      if (isPlaceholderSiteUrl(rule && rule.siteUrl)) {
        return finalizeDiagnosis([
          buildConclusion('search', false, RULE_HEALTH_PLACEHOLDER_DETAIL, {
            fixHint: RULE_HEALTH_PLACEHOLDER_HINT,
            fixTarget: 'siteUrl',
          }),
        ])
      }

      const stages = []

      let searchData
      try {
        searchData = await adapter.getData('/api/search', { q: key, rule })
      } catch (error) {
        if (stale()) {
          return null
        }
        return finalizeDiagnosis([...stages, buildErrorConclusion('search', error)])
      }
      if (stale()) {
        return null
      }

      const searchConclusion = buildSearchConclusion(Array.isArray(searchData) ? searchData.length : 0)
      stages.push(searchConclusion)
      if (!searchConclusion.ok) {
        return finalizeDiagnosis(stages)
      }

      const first = searchData[0]
      const detailUrl = first && typeof first === 'object' ? first.detailUrl : ''
      if (typeof detailUrl !== 'string' || detailUrl.trim() === '') {
        stages.push(
          buildConclusion('detail', false, RULE_HEALTH_DETAIL_NO_LINK_DETAIL, {
            fixHint: RULE_HEALTH_DETAIL_NO_LINK_HINT,
            fixTarget: 'selectors.search.link',
          }),
        )
        return finalizeDiagnosis(stages)
      }

      let detailData
      try {
        detailData = await adapter.getData('/api/detail', { url: detailUrl, rule })
      } catch (error) {
        if (stale()) {
          return null
        }
        return finalizeDiagnosis([...stages, buildErrorConclusion('detail', error)])
      }
      if (stale()) {
        return null
      }

      const detailConclusion = buildDetailConclusion(detailData)
      stages.push(detailConclusion)
      if (!detailConclusion.ok) {
        return finalizeDiagnosis(stages)
      }

      const seasons = Array.isArray(detailData) ? detailData : []
      let episodeUrl = ''
      for (const season of seasons) {
        const episodes = season && Array.isArray(season.episodes) ? season.episodes : []
        for (const episode of episodes) {
          const candidate = episode && typeof episode === 'object' ? episode.detailUrl : ''
          if (typeof candidate === 'string' && candidate.trim() !== '') {
            episodeUrl = candidate
            break
          }
        }
        if (episodeUrl) {
          break
        }
      }

      if (!episodeUrl) {
        stages.push(
          buildConclusion('play', false, RULE_HEALTH_PLAY_NO_LINK_DETAIL, {
            fixHint: RULE_HEALTH_PLAY_NO_LINK_HINT,
            fixTarget: 'selectors.detail.episodeLink',
          }),
        )
        return finalizeDiagnosis(stages)
      }

      let playData
      try {
        playData = await adapter.getData('/api/play', { url: episodeUrl, rule })
      } catch (error) {
        if (stale()) {
          return null
        }
        return finalizeDiagnosis([...stages, buildErrorConclusion('play', error)])
      }
      if (stale()) {
        return null
      }

      const playUrl = typeof playData === 'string'
        ? playData
        : playData && typeof playData === 'object' ? playData.playUrl || playData.url || '' : ''
      stages.push(buildPlayConclusion(playUrl))
      return finalizeDiagnosis(stages)
    } catch (error) {
      // 兜底：即使出现未预期的异常也只给中文结论，绝不把异常抛给界面。
      if (stale()) {
        return null
      }
      return finalizeDiagnosis([buildErrorConclusion('search', error)])
    }
  }

  return { diagnose }
}

const ruleDiagnosisService = createRuleDiagnosisService()
export default ruleDiagnosisService

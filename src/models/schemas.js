/**
 * 数据模型与全局常量。
 * 本文件只放「纯数据」：默认字段、键名、校验函数；不碰 localStorage，也不碰界面。
 */

// 统一存储键前缀（系统设计第 8 节第 2 条）
export const STORAGE_PREFIX = 'drama_hub:'

export const STORAGE_KEYS = {
  RULES: `${STORAGE_PREFIX}rules`,
  PROGRESS: `${STORAGE_PREFIX}progress`,
  HISTORY: `${STORAGE_PREFIX}history`,
  FOLLOWING: `${STORAGE_PREFIX}following`,
  SETTINGS: `${STORAGE_PREFIX}settings`,
  CALENDAR: `${STORAGE_PREFIX}calendar`,
  NOTIFICATION: `${STORAGE_PREFIX}notification`,
  // 用户自行订阅的规则仓库：只保存地址与本地拉取的解析结果，应用不内置任何仓库内容
  REPOS: `${STORAGE_PREFIX}repos`,
  REPO_CACHE: `${STORAGE_PREFIX}repo-cache`,
}

// 最多 5 条规则，搜索并发上限也是 5（系统设计第 8 节第 10 条）
export const MAX_RULES = 5

// 三处共用的合规文案：规则页横幅、设置页免责声明、README
export const DISCLAIMER_TEXT =
  '本应用不托管、不分发任何内容，仅提供规则解析与本地播放管理；请遵守相关法律法规。'

// 内置规则模板专用说明：首次启动引导、规则页内置区、设置页、README 四处共用同一文案
export const BUILTIN_RULES_DISCLAIMER_TEXT =
  '本应用附带的是通用解析规则模板，仅描述如何从网页结构中提取信息，不含任何影视内容，也不指向或推广任何站点。模板默认不启用；是否启用、访问哪个站点，由你自行决定并须遵守当地法律与目标站点服务条款。'

// 内置模板启用后写入普通规则的来源标识，同时体现在规则名称后缀上
export const BUILTIN_RULE_SOURCE = 'builtin'
export const BUILTIN_RULE_NAME_SUFFIX = '（内置）'

// 规则导出 / 分享处的统一合规提示，与免责声明口径保持一致
export const RULE_SHARE_DISCLAIMER_TEXT =
  '规则仅含解析配置，不含内容；请仅分享你有权使用的规则，遵守目标站点条款。'

// 规则仓库专用说明：与四处既有免责声明口径一致，强调「机制由应用提供、内容由用户自带」
export const RULE_REPOSITORY_DISCLAIMER_TEXT =
  '仓库由你自行订阅，应用不内置、不推荐任何站点；规则只含解析配置，请仅使用你有权限访问的站点并遵守其条款。'

/* ------------------------------------------------------------------ *
 * 新手首用闭环 + 规则体检文案（集中管理，与上方免责声明口径一致）
 * ------------------------------------------------------------------ */

/** 全站标语：强调规则由用户自带，应用不内置站点与片源。 */
export const APP_TAGLINE = '规则由你自带 · 应用不内置站点与片源'

/** 没有规则时搜索为空属于预期行为，必须在新手引导里讲清楚。 */
export const ONBOARDING_NO_RULE_HINT =
  '没有规则时搜不到剧集是设计如此，不是故障：应用不内置站点与片源，需要先导入并启用你自己的规则。'

/** 首屏三步图：准备规则 → 导入并启用 → 搜索观看。 */
export const ONBOARDING_STEPS_LABEL = '上手三步'
export const ONBOARDING_PATHS_LABEL = '选择上手方式'
export const ONBOARDING_STEPS = [
  { title: '准备规则', detail: '用你自己的规则文件，或按示例格式填写站点地址与选择器。' },
  { title: '导入并启用', detail: '在「规则」页粘贴 JSON 导入，或启用模板后改成你的站点。' },
  { title: '搜索观看', detail: '回到首页搜索关键词，进入详情找到分集后播放。' },
]

/** 勾选内置模板时的即时提示：模板只是格式示例，不能用于真实搜索。 */
export const ONBOARDING_TEMPLATE_WARNING =
  '注意：这是格式示例（example.com），不能用来搜剧。请改成你有权限访问的真实站点地址与选择器。'

/** 新手折叠区与选择器小抄。 */
export const ONBOARDING_BEGINNER_TITLE = '3 分钟认识规则'
export const ONBOARDING_BEGINNER_SUMMARY =
  '规则是一份「从哪里取什么」的配置：siteUrl 指向站点首页，选择器告诉应用到页面的哪个位置找剧名、链接、分集和播放地址。'
export const ONBOARDING_SELECTOR_CHEATSHEET = [
  { token: '.类名', meaning: '找带这个 class 的元素，例如 .result-item。' },
  { token: '#id', meaning: '找指定 id 的元素，例如 #player。' },
  { token: '@href', meaning: '取元素的 href 链接，例如 a.title@href。' },
  { token: '@text', meaning: '取元素里的文字，例如 a.title@text。' },
]
export const ONBOARDING_EDITOR_HINT =
  '不熟悉 JSON？可以用可视化编辑器逐项填写，保存后再到规则页确认并启用。'
export const ONBOARDING_CTA_EXISTING = '我已有规则'
export const ONBOARDING_CTA_BEGINNER = '我是新手'
export const ONBOARDING_CTA_EDITOR = '打开可视化编辑器'
export const ONBOARDING_EXISTING_HINT = '进入规则管理后，已为你定位到 JSON 输入框。'

/** 规则体检：阶段标题与固定中文结论。 */
/** 结论中的动态中文句式统一在这里生成，避免文案散落在服务层。 */
export const RULE_HEALTH_SEARCH_HIT = (count) => `命中 ${count} 条结果。`
export const RULE_HEALTH_DETAIL_PARSED = (seasons, episodes) => `解析出 ${seasons} 季、${episodes} 集。`
export const RULE_HEALTH_PLAY_FOUND = '已解析到播放地址。'
export const RULE_HEALTH_UNKNOWN_DETAIL = '本次体检没有得出结论，请重试。'
export const RULE_HEALTH_PANEL_LABEL = '规则体检'

export const RULE_HEALTH_TITLES = {
  search: '搜索页解析',
  detail: '详情页解析',
  play: '播放地址解析',
  done: '体检完成',
}
export const RULE_HEALTH_LABELS = {
  search: '搜索页',
  detail: '详情页',
  play: '播放地址',
}
export const RULE_HEALTH_KEYWORD_REQUIRED = '请先填写测试关键词，体检不会保存关键词。'
export const RULE_HEALTH_KEYWORD_HINT = '关键词只用于本次请求，不会写入本地。'
export const RULE_HEALTH_KEYWORD_FIX_HINT = '请填写一个测试关键词后重新开始体检。'
export const RULE_HEALTH_PLACEHOLDER_DETAIL =
  'siteUrl 仍是占位域名 example.com，体检已停止，没有发出任何网络请求。'
export const RULE_HEALTH_PLACEHOLDER_HINT =
  '占位域名只用于演示格式，请改成你有权限访问的真实站点首页。'
export const RULE_HEALTH_SEARCH_EMPTY_DETAIL = '未匹配到任何剧集。'
export const RULE_HEALTH_SEARCH_EMPTY_HINT =
  'search.list 选择器没有匹配到列表元素，或搜索地址模板与站点不一致。'
export const RULE_HEALTH_DETAIL_NO_LINK_DETAIL = '首条结果没有可用的详情链接。'
export const RULE_HEALTH_DETAIL_NO_LINK_HINT =
  'search.link 选择器没有取到 href，请检查是否写了 @href。'
export const RULE_HEALTH_DETAIL_EMPTY_DETAIL = '命中剧集但没有解析出分集。'
export const RULE_HEALTH_DETAIL_EMPTY_HINT =
  'detail.episodes 选择器没有匹配到分集元素，或详情地址需要登录。'
export const RULE_HEALTH_PLAY_NO_LINK_DETAIL = '首集没有可用的播放地址。'
export const RULE_HEALTH_PLAY_NO_LINK_HINT =
  'detail.episodeLink 选择器没有取到链接，或该集需要登录。'
export const RULE_HEALTH_PLAY_VIDEO_EMPTY_HINT =
  'play.videoSrc 选择器没有匹配到视频地址，或该地址需要登录。'
export const RULE_HEALTH_DONE_DETAIL = '搜索、详情、播放三段都通过，这条规则可以走通。'
export const RULE_HEALTH_IDLE_DETAIL = '待体检：填写关键词并点击「开始体检」。'
export const RULE_HEALTH_PENDING_DETAIL = '等待上一段完成…'
export const RULE_HEALTH_SKIPPED_DETAIL = '未执行：上一段未通过。'
export const RULE_HEALTH_RUNNING = '正在体检，请稍候…'
export const RULE_HEALTH_EDIT = '去修改'
export const RULE_HEALTH_REASON = '可能原因：'
export const RULE_HEALTH_SUGGEST_PREFIX = '（建议字段：'
export const RULE_HEALTH_SUGGEST_SUFFIX = '）'
export const RULE_HEALTH_BADGE_PASS = '通过'
export const RULE_HEALTH_BADGE_FAIL = '未通过'
export const RULE_HEALTH_BADGE_RUNNING = '体检中'
export const RULE_HEALTH_BADGE_PENDING = '待体检'
export const RULE_HEALTH_BADGE_IDLE = '未体检'
export const RULE_HEALTH_BADGE_OK = '搜索可用'
export const RULE_HEALTH_BADGE_FAILED = '体检失败'
export const RULE_HEALTH_BADGE_DONE = '体检通过'
export const RULE_HEALTH_OPEN = '体检'
export const RULE_HEALTH_CLOSE = '收起体检'
export const RULE_HEALTH_START = '开始体检'
export const RULE_HEALTH_BUSY = '体检中…'
export const RULE_HEALTH_FIELD_LABEL = '测试关键词'
export const RULE_HEALTH_FIELD_PLACEHOLDER = '输入一个你想搜的剧名或关键词'
export const RULE_HEALTH_RESULT_LABEL = '体检结果'
export const RULE_HEALTH_NO_FIX_TARGET = '请检查规则配置后重试。'

/** 错误映射：所有面向用户的错误一律中文，原始英文报错不直接展示。 */
export const RULE_HEALTH_ERROR_TEXT = {
  timeout: {
    detail: '请求超时，本次体检未完成。',
    hint: '站点响应太慢或无法访问，请确认你有权限访问后重试。',
    target: 'siteUrl',
  },
  offline: {
    detail: '无法连接本地服务，本次体检未完成。',
    hint: '本地服务没有启动，请先运行 npm run dev。',
    target: '',
  },
  unsafe: {
    detail: '站点地址没有通过安全检查，本次体检未完成。',
    hint: '地址不是公开的 http(s) 站点，请改成你有权限访问的真实首页。',
    target: 'siteUrl',
  },
  selector: {
    detail: '选择器写法不正确，本次体检未完成。',
    hint: 'CSS 选择器语法有误，请检查该阶段的选择器字段。',
    target: '',
  },
  emptyPage: {
    detail: '站点没有返回可解析的页面内容，本次体检未完成。',
    hint: '页面需要登录或有访问限制，请确认地址可以直接打开。',
    target: 'siteUrl',
  },
  generic: {
    detail: '体检请求失败，本次体检未完成。',
    hint: '站点地址不可访问或规则字段不正确，请检查后重试。',
    target: '',
  },
}

/** 规则市场空态：明确「不订阅仓库也能用」，并给出三条路径。 */
export const MARKET_EMPTY_TITLE = '不订阅仓库也能用'
export const MARKET_EMPTY_DESCRIPTION =
  '仓库只是方便你浏览自己订阅的规则；规则由你自带，应用不内置、不推荐任何站点。下面三条路径任选一条即可。'
export const MARKET_EMPTY_PATHS = [
  { label: '添加仓库', text: '填入你自己的 index.json 地址，预览后勾选导入。' },
  { label: '粘贴 JSON', text: '把已有规则 JSON 粘贴到「规则」页，校验通过后导入。' },
  { label: '可视化编辑器', text: '不熟悉 JSON 就逐项填写表单，保存后再启用。' },
]
export const MARKET_EMPTY_CTA_REPO = '添加仓库'
export const MARKET_EMPTY_CTA_JSON = '粘贴 JSON 导入'
export const MARKET_EMPTY_CTA_EDITOR = '可视化编辑器'

// 元数据（可选联网）：TMDB 官方要求的署名原文，逐字保留英文，不放进日志。
export const TMDB_ATTRIBUTION_TEXT =
  'This product uses the TMDB API but is not endorsed or certified by TMDB.'

// 元数据区的隐私说明：与「用户自带 Key、只存本机」的底线一致。
export const METADATA_PRIVACY_TEXT =
  '仅你本机保存，不上传、不收集；不填则完全离线，不影响追剧。'

// 未配置 Token 时各服务共用的中文提示（只提示，不报错、不白屏）。
export const NO_METADATA_TOKEN_HINT =
  '尚未配置 TMDB Read Access Token，请在「设置 → 元数据」填写后使用。'

/** 返回 ISO 8601 格式的时间字符串。 */
export function nowIso() {
  return new Date().toISOString()
}

/** 进度唯一键：dramaId:季:集（系统设计第 8 节第 7 条）。 */
export function buildProgressKey(dramaId, season, episode) {
  return `${dramaId}:${season}:${episode}`
}

/* ------------------------------------------------------------------ *
 * 各实体默认字段
 * ------------------------------------------------------------------ */

export function createDefaultSearchSelector() {
  return {
    urlTemplate: '',
    list: '',
    title: '',
    link: '',
    cover: '',
    year: '',
    region: '',
    version: '',
  }
}

export function createDefaultDetailSelector() {
  return {
    seasons: '',
    seasonTitle: '',
    episodes: '',
    episodeTitle: '',
    episodeLink: '',
  }
}

export function createDefaultPlaySelector() {
  return {
    videoSrc: '',
  }
}

export function createDefaultSelectors() {
  return {
    search: createDefaultSearchSelector(),
    detail: createDefaultDetailSelector(),
    play: createDefaultPlaySelector(),
  }
}

/** 一条规则的默认结构。id 与 createdAt 由 RuleService 在导入时补齐。 */
export function createDefaultRule() {
  return {
    id: '',
    name: '',
    siteUrl: '',
    enabled: true,
    selectors: createDefaultSelectors(),
    createdAt: '',
  }
}

export function createDefaultEpisode() {
  return { index: 0, title: '', detailUrl: '', playUrl: '' }
}

export function createDefaultSeason() {
  return { index: 0, title: '', episodes: [] }
}

export function createDefaultDrama() {
  return {
    id: '',
    title: '',
    year: 0,
    region: '',
    version: '',
    coverUrl: '',
    detailUrl: '',
    updateStatus: '',
    following: false,
    seasons: [],
  }
}

export function createDefaultWatchProgress() {
  return {
    key: '',
    dramaId: '',
    season: 0,
    episode: 0,
    positionSeconds: 0,
    durationSeconds: 0,
    updatedAt: '',
  }
}

export function createDefaultHistory() {
  return {
    dramaId: '',
    title: '',
    coverUrl: '',
    season: 0,
    episode: 0,
    watchedAt: '',
  }
}

/** 一条追剧日程：weekday 为 1–7（周一到周日），time 为本地 HH:mm 或空（时间待定）。 */
export function createDefaultCalendarEntry() {
  return {
    id: '',
    dramaId: '',
    title: '',
    weekday: 1,
    time: '',
    note: '',
    createdAt: '',
    updatedAt: '',
  }
}

/** 元数据（可选）默认设置：Token 永远为空，只由用户在设置页填写并存本机。 */
export function createDefaultMetadataSettings() {
  return { token: '' }
}

export function createDefaultSettings() {
  return {
    rememberProgress: true,
    showDisclaimer: true,
    // 首次启动引导：新用户展示一次，进入应用时写回；老用户由 settingsService 判定不打扰
    onboardingCompleted: false,
    // 与 App 的初始主题保持一致：没有设置过时默认深色
    theme: 'dark',
    // 可选联网元数据：老数据没有该字段时由 settingsService.normalize 补齐
    metadata: createDefaultMetadataSettings(),
  }
}

/* ------------------------------------------------------------------ *
 * 简单校验
 * ------------------------------------------------------------------ */

/** 判断一个值是不是「有内容的字符串」。 */
function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0
}

/** 判断一个值是不是普通对象（不是数组、不是 null）。 */
function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * 校验一条规则，返回 { ok, msg }。
 * 必填字段缺失时给出中文提示；选填字段（封面、地区等）允许留空。
 */
export function validateRule(rule) {
  if (!isPlainObject(rule)) {
    return { ok: false, msg: '规则内容必须是一个 JSON 对象。' }
  }
  if (!isNonEmptyString(rule.id)) {
    return { ok: false, msg: '规则缺少 id 字段。' }
  }
  if (!isNonEmptyString(rule.name)) {
    return { ok: false, msg: '规则缺少 name（名称）字段。' }
  }
  if (!isNonEmptyString(rule.siteUrl)) {
    return { ok: false, msg: '规则缺少 siteUrl（站点地址）字段。' }
  }

  let parsedUrl
  try {
    parsedUrl = new URL(rule.siteUrl)
  } catch (error) {
    return { ok: false, msg: '站点地址格式不正确，请以 http:// 或 https:// 开头。' }
  }
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    return { ok: false, msg: '站点地址只支持 http:// 或 https:// 开头。' }
  }

  if (!isPlainObject(rule.selectors)) {
    return { ok: false, msg: '规则缺少 selectors（选择器）对象。' }
  }

  const search = rule.selectors.search
  if (!isPlainObject(search)) {
    return { ok: false, msg: '缺少 selectors.search（搜索选择器）。' }
  }
  if (!isNonEmptyString(search.urlTemplate)) {
    return { ok: false, msg: '缺少 search.urlTemplate（搜索地址模板）。' }
  }
  if (!search.urlTemplate.includes('{keyword}')) {
    return { ok: false, msg: '搜索地址模板必须包含 {keyword} 占位符。' }
  }
  for (const field of ['list', 'title', 'link']) {
    if (!isNonEmptyString(search[field])) {
      return { ok: false, msg: `缺少 search.${field}（搜索选择器）。` }
    }
  }

  const detail = rule.selectors.detail
  if (!isPlainObject(detail)) {
    return { ok: false, msg: '缺少 selectors.detail（详情选择器）。' }
  }
  for (const field of ['seasons', 'episodes', 'episodeTitle', 'episodeLink']) {
    if (!isNonEmptyString(detail[field])) {
      return { ok: false, msg: `缺少 detail.${field}（详情选择器）。` }
    }
  }

  const play = rule.selectors.play
  if (!isPlainObject(play)) {
    return { ok: false, msg: '缺少 selectors.play（播放选择器）。' }
  }
  if (!isNonEmptyString(play.videoSrc)) {
    return { ok: false, msg: '缺少 play.videoSrc（播放地址选择器）。' }
  }

  return { ok: true, msg: '校验通过' }
}

/**
 * 校验一条追剧日程，返回 { ok, msg }。
 * 剧名必填；星期必须是 1–7；时间可留空，填写时须为 24 小时制 HH:mm；备注限 200 字。
 */
export function validateCalendarEntry(entry) {
  if (!isPlainObject(entry)) {
    return { ok: false, msg: '日程内容必须是一个对象。' }
  }
  if (!isNonEmptyString(entry.title) || entry.title.trim().length > 80) {
    return { ok: false, msg: '请填写剧名，且不超过 80 个字符。' }
  }
  const weekday = Number(entry.weekday)
  if (!Number.isInteger(weekday) || weekday < 1 || weekday > 7) {
    return { ok: false, msg: '请选择星期（周一到周日）。' }
  }
  const time = typeof entry.time === 'string' ? entry.time.trim() : ''
  if (time !== '' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    return { ok: false, msg: '更新时间请按 24 小时制填写，如 20:00。' }
  }
  const note = typeof entry.note === 'string' ? entry.note.trim() : ''
  if (note.length > 200) {
    return { ok: false, msg: '备注最多 200 个字符。' }
  }
  return { ok: true, msg: '校验通过' }
}

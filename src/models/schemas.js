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

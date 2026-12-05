import apiClient from '../api/client.js'
import storage from './storage.js'
import ruleService from './ruleService.js'
import { createDefaultRule, MAX_RULES, nowIso, STORAGE_KEYS, validateRule } from '../models/schemas.js'
import { validateMediaUrl } from '../utils/mediaUrl.js'

/**
 * 规则仓库订阅服务：只管理「用户自己提供的仓库地址」与本地解析结果。
 *
 * 边界（非常重要）：
 * - 应用不内置、不推荐、不排行榜任何仓库或站点；
 * - 仓库文件只经后端 /api/repo/fetch 代理拉取，前端不做跨站请求；
 * - 服务器不缓存仓库内容，解析结果只存浏览器 localStorage；
 * - 每条规则都要过 validateRule + siteUrl 安全校验，坏条目跳过并给中文提示；
 * - 仓库更新只返回差异，必须由用户在界面确认后才写回本地，绝不静默覆盖。
 */

const MAX_REPOS = 10
const MAX_RULES_PER_REPO = 50
const FETCH_CONCURRENCY = 2

/** 拉取队列：同一仓库同时只发一个请求，最多两个并发，避免用户连点造成重复请求。 */
const pendingQueue = []
const inflight = new Map()
let runningTasks = 0

/** 判断一个值是不是普通对象。 */
function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** 把任意值转成安全字符串。 */
function toText(value) {
  return typeof value === 'string' ? value.trim() : ''
}

/** 按键名排序的稳定序列化：服务端调整 JSON 字段顺序不会误报「仓库有更新」。 */
function stableStringify(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) === undefined ? 'null' : JSON.stringify(value)
  }
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(',')}]`
  }
  return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`
}

/** 稳定字符串哈希（FNV-1a），用于文件版本指纹与确定性 id，不含任何网络调用。 */
function stableHash(text) {
  const source = typeof text === 'string' ? text : ''
  let hash = 0x811c9dc5
  for (let index = 0; index < source.length; index += 1) {
    hash ^= source.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(16).padStart(8, '0')
}

/** 生成一个仓库内稳定的规则 id：同一仓库的同一条规则重复导入不会覆盖别的规则。 */
function buildRepoRuleId(url, name, siteUrl, version) {
  return `repo_${stableHash(url)}_${stableHash(`${name}|${siteUrl}|${version}`)}`
}

/** 从仓库 URL 得出来源标识，仅用于界面展示，不代表推荐或背书。 */
export function sourceLabel(url) {
  const text = toText(url)
  if (!text) {
    return '用户订阅'
  }
  try {
    const hostname = new URL(text).hostname.toLowerCase()
    if (hostname === 'raw.githubusercontent.com') return 'GitHub Raw'
    if (hostname === 'gist.githubusercontent.com' || hostname === 'gist.github.com') return 'GitHub Gist'
    return hostname
  } catch (error) {
    return '用户订阅'
  }
}

/** 读取订阅列表；坏数据一律跳过，不拖垮页面。 */
export function listRepos() {
  try {
    const raw = storage.get(STORAGE_KEYS.REPOS, [])
    if (!Array.isArray(raw)) {
      return []
    }
    const seen = new Set()
    return raw
      .map((item) => {
        if (!isPlainObject(item) || !toText(item.url)) {
          return null
        }
        const check = validateMediaUrl(item.url)
        if (!check.ok) {
          console.warn('已跳过一条不安全的仓库订阅记录。')
          return null
        }
        const url = check.url
        // 同一地址在存储里出现多次时只保留第一条，避免重复刷新与重复安装提示。
        if (seen.has(url)) {
          console.warn('已跳过一条重复的规则仓库订阅。')
          return null
        }
        seen.add(url)
        return {
          url,
          name: toText(item.name) || '未命名仓库',
          version: toText(item.version) || '未标注',
          description: toText(item.description),
          author: toText(item.author),
          source: toText(item.source) || sourceLabel(url),
          fetchedAt: toText(item.fetchedAt) || nowIso(),
          hash: toText(item.hash),
          ruleCount: Number.isInteger(item.ruleCount) && item.ruleCount >= 0 ? item.ruleCount : 0,
        }
      })
      .filter(Boolean)
  } catch (error) {
    console.warn('读取仓库订阅失败，已按空列表处理：', error)
    return []
  }
}

/** 写入订阅列表；存储不可用时抛中文错误。 */
function writeRepos(repos) {
  if (!storage.set(STORAGE_KEYS.REPOS, repos)) {
    throw new Error('仓库订阅保存失败，请检查浏览器存储设置后重试。')
  }
  return true
}

/** 读取本地仓库内容缓存，永远返回普通对象。 */
function readCache() {
  try {
    const raw = storage.get(STORAGE_KEYS.REPO_CACHE, {})
    if (!isPlainObject(raw)) {
      return {}
    }
    const clean = {}
    Object.entries(raw).forEach(([key, value]) => {
      if (isPlainObject(value) && Array.isArray(value.rules)) {
        clean[key] = value
      }
    })
    return clean
  } catch (error) {
    console.warn('读取仓库缓存失败，已按空缓存处理：', error)
    return {}
  }
}

/** 写入本地仓库内容缓存。 */
function writeCache(cache) {
  if (!storage.set(STORAGE_KEYS.REPO_CACHE, cache)) {
    throw new Error('仓库预览缓存保存失败，请检查浏览器存储空间后重试。')
  }
  return true
}

/** 从 manifest 的一条规则构建可校验的 Rule；失败时返回中文原因，不抛异常。 */
function buildRuleFromEntry(entry, url, index, usedIds = new Set()) {
  const label = `第 ${index + 1} 条规则`
  if (!isPlainObject(entry)) {
    return { error: `${label}不是 JSON 对象，已跳过。` }
  }

  const name = toText(entry.name)
  const version = toText(entry.version)
  const siteUrl = toText(entry.siteUrl)
  if (!name) {
    return { error: `${label}缺少 name（名称），已跳过。` }
  }
  if (!version) {
    return { error: `${label}「${name}」缺少 version（版本），已跳过。` }
  }
  if (!siteUrl) {
    return { error: `${label}「${name}」缺少 siteUrl（站点地址），已跳过。` }
  }
  const urlCheck = validateMediaUrl(siteUrl)
  if (!urlCheck.ok) {
    return { error: `${label}「${name}」的 siteUrl 不安全或格式不正确：${urlCheck.message} 已跳过。` }
  }

  const defaults = createDefaultRule()
  const rawSelectors = isPlainObject(entry.selectors) ? entry.selectors : {}
  const selectors = {}
  for (const groupName of ['search', 'detail', 'play']) {
    const groupDefaults = defaults.selectors[groupName]
    const rawGroup = isPlainObject(rawSelectors[groupName]) ? rawSelectors[groupName] : {}
    const picked = {}
    for (const field of Object.keys(groupDefaults)) {
      picked[field] = toText(rawGroup[field])
    }
    selectors[groupName] = picked
  }

  // 同一个仓库里重复出现同名同版本规则时，稳定哈希会算出同一个 id；
  // 追加出现位置保证预览列表的 key 与「已导入」标记不会串到另一条规则。
  const baseId = buildRepoRuleId(url, name, siteUrl, version)
  let id = baseId
  let suffix = 2
  let reusedId = false
  while (usedIds.has(id)) {
    id = `${baseId}_${suffix}`
    suffix += 1
    reusedId = true
  }
  usedIds.add(id)

  const rule = {
    ...defaults,
    id,
    name,
    siteUrl: urlCheck.url,
    // 延续「知情选择」：仓库规则导入后默认停用，用户确认站点与选择器后自行启用
    enabled: false,
    selectors,
    version,
    description: toText(entry.description),
    source: `repo:${url}`,
    createdAt: nowIso(),
  }
  const check = validateRule(rule)
  if (!check.ok) {
    return { error: `${label}「${name}」未通过校验：${check.msg} 已跳过。` }
  }
  return { rule, reusedId }
}

/**
 * 解析并校验 manifest。
 * manifest 结构错误时抛中文 Error；个别规则出错只放进 skipped，不影响其它规则预览。
 */
export function parseManifest(manifest, rawUrl) {
  if (!isPlainObject(manifest)) {
    throw new Error('仓库文件内容必须是一个 JSON 对象。')
  }
  const url = toText(rawUrl)
  if (!url) {
    throw new Error('缺少仓库地址，无法解析仓库内容。')
  }

  const name = toText(manifest.name)
  const version = toText(manifest.version)
  if (!name) {
    throw new Error('仓库缺少 name（名称）字段。')
  }
  if (!version) {
    throw new Error('仓库缺少 version（版本）字段。')
  }
  if (!Array.isArray(manifest.rules)) {
    throw new Error('仓库缺少 rules（规则数组）字段。')
  }

  const skipped = []
  const warnings = []
  const source = manifest.rules.slice(0, MAX_RULES_PER_REPO)
  if (manifest.rules.length > MAX_RULES_PER_REPO) {
    warnings.push(`仓库共有 ${manifest.rules.length} 条规则，出于安全考虑只展示前 ${MAX_RULES_PER_REPO} 条。`)
  }

  const rules = []
  const usedIds = new Set()
  let duplicatedIds = 0
  source.forEach((entry, index) => {
    const result = buildRuleFromEntry(entry, url, index, usedIds)
    if (result.rule) {
      if (result.reusedId) {
        duplicatedIds += 1
      }
      rules.push(result.rule)
    } else {
      skipped.push(result.error)
      console.warn(result.error)
    }
  })

  if (duplicatedIds > 0) {
    warnings.push(`仓库内有 ${duplicatedIds} 条同名同版本规则，已给重复项加上序号区分，导入时请看清名称。`)
  }
  return {
    url,
    name,
    version,
    description: toText(manifest.description),
    author: toText(manifest.author),
    hash: stableHash(stableStringify(manifest)),
    rules,
    skipped,
    warnings,
    fetchedAt: nowIso(),
  }
}

/** 取出队列中的下一个任务执行；执行完再取，保证并发上限。 */
function pumpQueue() {
  while (runningTasks < FETCH_CONCURRENCY && pendingQueue.length > 0) {
    const job = pendingQueue.shift()
    runningTasks += 1
    Promise.resolve()
      .then(job.task)
      .then(job.resolve, job.reject)
      .then(() => {
        runningTasks -= 1
        pumpQueue()
      })
  }
}

/** 把任务放进队列；同一个地址在飞行中时复用同一个 Promise。 */
function enqueue(key, task) {
  if (inflight.has(key)) {
    return inflight.get(key)
  }
  const promise = new Promise((resolve, reject) => {
    pendingQueue.push({ task, resolve, reject })
  })
  inflight.set(key, promise)
  const clear = () => {
    inflight.delete(key)
  }
  promise.then(clear, clear)
  pumpQueue()
  return promise
}

/**
 * 拉取并解析用户提供的仓库地址。
 * 前端先做一次安全校验，真正网络请求仍由后端代理完成（SSRF 防护在服务端）。
 */
export function fetchManifest(rawUrl) {
  const check = validateMediaUrl(rawUrl)
  if (!check.ok) {
    return Promise.reject(new Error(check.message))
  }
  const url = check.url
  return enqueue(url, async () => {
    let data
    try {
      data = await apiClient.postData('/api/repo/fetch', { url })
    } catch (error) {
      throw new Error(`拉取仓库失败：${error.message || '请稍后重试。'}`)
    }
    return parseManifest(data, url)
  })
}

/** 新增订阅：重复地址直接拒绝，提醒用户用「刷新」检查更新。 */
export function subscribe(parsed) {
  if (!parsed || !isPlainObject(parsed) || !toText(parsed.url)) {
    throw new Error('仓库内容异常，无法订阅，请重新拉取。')
  }
  const url = toText(parsed.url)
  const repos = listRepos()
  if (repos.some((repo) => repo.url === url)) {
    throw new Error('这个仓库已经订阅过了，请用「刷新」检查更新。')
  }
  if (repos.length >= MAX_REPOS) {
    throw new Error(`最多订阅 ${MAX_REPOS} 个仓库，请先删除不需要的仓库。`)
  }
  const repo = {
    url,
    name: toText(parsed.name) || '未命名仓库',
    version: toText(parsed.version) || '未标注',
    description: toText(parsed.description),
    author: toText(parsed.author),
    source: sourceLabel(url),
    fetchedAt: toText(parsed.fetchedAt) || nowIso(),
    hash: toText(parsed.hash),
    ruleCount: Array.isArray(parsed.rules) ? parsed.rules.length : 0,
  }
  repos.push(repo)
  writeRepos(repos)
  const cache = readCache()
  cache[url] = parsed
  writeCache(cache)
  return repo
}

/** 读取某个仓库的本地缓存（未订阅或缓存损坏时返回 null）。 */
export function getCached(url) {
  const text = toText(url)
  if (!text) {
    return null
  }
  const cached = readCache()[text]
  if (!cached) {
    return null
  }
  return {
    ...cached,
    rules: Array.isArray(cached.rules) ? cached.rules : [],
    skipped: Array.isArray(cached.skipped) ? cached.skipped : [],
    warnings: Array.isArray(cached.warnings) ? cached.warnings : [],
  }
}

/**
 * 比较已订阅版本与新拉取的内容。
 * 只返回差异，不写盘；界面必须让用户确认后才调用 saveFetched。
 */
export function checkUpdate(parsed) {
  if (!parsed || !toText(parsed.url)) {
    throw new Error('仓库内容异常，无法检查更新。')
  }
  const repo = listRepos().find((item) => item.url === toText(parsed.url))
  if (!repo) {
    throw new Error('没有找到这个订阅，请重新添加仓库地址。')
  }
  const reasons = []
  if (repo.version !== toText(parsed.version)) {
    reasons.push(`版本从「${repo.version}」变为「${toText(parsed.version)}」`)
  }
  if (repo.hash !== toText(parsed.hash)) {
    reasons.push('仓库内容有变化（文件指纹不同）')
  }
  return { changed: reasons.length > 0, reasons, repo, parsed }
}

/** 用户确认后才写入订阅元数据与本地预览缓存。 */
export function saveFetched(parsed) {
  if (!parsed || !toText(parsed.url)) {
    throw new Error('仓库内容异常，无法保存更新。')
  }
  const url = toText(parsed.url)
  const repos = listRepos()
  const index = repos.findIndex((repo) => repo.url === url)
  if (index === -1) {
    throw new Error('没有找到这个订阅，请重新添加仓库地址。')
  }
  repos[index] = {
    ...repos[index],
    name: toText(parsed.name) || repos[index].name,
    version: toText(parsed.version) || repos[index].version,
    description: toText(parsed.description),
    author: toText(parsed.author),
    fetchedAt: toText(parsed.fetchedAt) || nowIso(),
    hash: toText(parsed.hash),
    ruleCount: Array.isArray(parsed.rules) ? parsed.rules.length : 0,
  }
  writeRepos(repos)
  const cache = readCache()
  cache[url] = parsed
  writeCache(cache)
  return repos[index]
}

/** 删除订阅及本地缓存；不影响已经导入到本地的规则。 */
export function removeRepo(rawUrl) {
  const url = toText(rawUrl)
  if (!url) {
    throw new Error('没有找到要删除的仓库地址。')
  }
  const repos = listRepos().filter((repo) => repo.url !== url)
  writeRepos(repos)
  const cache = readCache()
  delete cache[url]
  writeCache(cache)
  return true
}

/**
 * 预览某个仓库的规则：只展示本地缓存内容，按本地规则 id 标记「已导入」。
 * 页面默认不勾选任何规则，是否导入完全由用户决定。
 */
export function listPreviewRules(rawUrl) {
  const cached = getCached(rawUrl)
  if (!cached) {
    return []
  }
  const localIds = new Set(ruleService.list().map((rule) => rule.id))
  return cached.rules.map((rule) => ({
    ...rule,
    alreadyImported: localIds.has(rule.id),
  }))
}

/**
 * 导入用户勾选的规则：只接受当前仓库缓存里出现过的规则，
 * 已导入的 id 自动跳过，其余走 ruleService 的统一校验与 5 条上限。
 */
export function importRules(rawUrl, selectedRules) {
  const url = toText(rawUrl)
  const cached = getCached(url)
  if (!cached) {
    throw new Error('仓库预览已过期，请先刷新仓库再导入。')
  }
  if (!Array.isArray(selectedRules) || selectedRules.length === 0) {
    throw new Error('请先勾选要导入的规则。')
  }
  const allowed = new Map(cached.rules.map((rule) => [rule.id, rule]))
  const localIds = new Set(ruleService.list().map((rule) => rule.id))
  const toImport = []
  const skipped = []

  selectedRules.forEach((item) => {
    const id = item && typeof item === 'object' ? toText(item.id) : ''
    const known = allowed.get(id)
    if (!known) {
      skipped.push('有一条规则不在当前仓库预览中，已跳过。')
      return
    }
    if (localIds.has(id)) {
      skipped.push(`规则「${known.name}」已经导入过了，已跳过。`)
      return
    }
    toImport.push(known)
    localIds.add(id)
  })

  // 规则上限在导入前就收敛：宁可跳过并说明，也不让整批导入失败。
  const remaining = Math.max(0, MAX_RULES - localIds.size)
  if (toImport.length > remaining) {
    toImport.slice(remaining).forEach((rule) => {
      skipped.push(`规则「${rule.name}」因规则数量已达上限（最多 ${MAX_RULES} 条）未导入。`)
    })
    toImport.length = remaining
  }
  if (toImport.length === 0) {
    throw new Error(skipped.join(' ') || '选中的规则已经导入过了，没有新增内容。')
  }
  const imported = ruleService.importAnyFromJson(JSON.stringify(toImport))
  return { imported, skipped }
}

const repoService = {
  listRepos,
  fetchManifest,
  parseManifest,
  subscribe,
  checkUpdate,
  saveFetched,
  removeRepo,
  getCached,
  listPreviewRules,
  importRules,
  sourceLabel,
}
export default repoService

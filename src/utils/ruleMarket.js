/**
 * 规则仓库页的纯展示辅助函数。
 *
 * 约束：
 * - 不发起任何网络请求，不修改任何数据；
 * - 安装状态严格按照「source === 'repo:' + 仓库地址」+ siteUrl 匹配本地规则，
 *   名称只在同一仓库来源的候选内消歧，绝不单独作为跨来源安装依据；
 *   版本只用字符串是否相等判断，不引入 semver；
 * - 只产出界面白名单字段，绝不向界面传递选择器原文。
 */

import ruleService from '../services/ruleService.js'

/** 把任意值转成安全文本。 */
export function toText(value) {
  return typeof value === 'string' ? value.trim() : ''
}

/** 从 URL 取主机名，解析失败时回退到原文（仅展示，不做跳转）。 */
export function hostnameOf(rawUrl) {
  const text = toText(rawUrl)
  if (!text) {
    return '站点地址未提供'
  }
  try {
    const parsed = new URL(text)
    return parsed.hostname.toLowerCase() || text
  } catch (error) {
    return text
  }
}

/** 站点地址归一化，只用于匹配；不改变任何原始数据。 */
export function normalizeSite(rawUrl) {
  const text = toText(rawUrl).replace(/\/+$/, '')
  if (!text) {
    return ''
  }
  try {
    const parsed = new URL(text)
    const path = parsed.pathname.replace(/\/+$/, '')
    return `${parsed.protocol}//${parsed.hostname.toLowerCase()}${path}`
  } catch (error) {
    return text.toLowerCase()
  }
}

/**
 * 统计「有内容」的选择器组数。
 * 这里只判断字段是否为空，返回的只有数字，不泄漏任何选择器原文。
 */
export function countSelectorGroups(selectors) {
  if (!selectors || typeof selectors !== 'object' || Array.isArray(selectors)) {
    return 0
  }
  return ['search', 'detail', 'play'].filter((group) => {
    const value = selectors[group]
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return false
    }
    return Object.values(value).some((field) => typeof field === 'string' && field.trim() !== '')
  }).length
}

/**
 * 在一组已按来源/站点过滤的候选中唯一定位一条规则。
 *
 * 优先级：id 精确命中 → trim 后的 name 恰好命中一条 → 候选仅一条且名称不冲突（兼容旧行为）。
 * id 非空但未命中时继续走名称消歧（版本升级会改变仓库规则 id）；仍无法唯一定位返回 null。
 * 纯函数：不读取数据、不修改参数、不发起请求；名称只在这批候选内消歧，不用于跨来源匹配。
 *
 * @param {object} target 待匹配的规则，可只含 id / name
 * @param {Array<object>} candidates 已过滤的候选规则
 * @returns {object | null} 命中的候选规则，无法唯一定位时为 null
 */
export function pickMatchingRule(target, candidates) {
  if (!target || typeof target !== 'object' || !Array.isArray(candidates)) {
    return null
  }
  const safeCandidates = candidates.filter((item) => (
    item && typeof item === 'object' && !Array.isArray(item)
  ))
  if (safeCandidates.length === 0) {
    return null
  }

  const targetId = toText(target.id)
  // 同一版本下仓库规则 id 与本地规则 id 相同，优先精确命中，避免同名误指。
  const exactId = targetId
    ? safeCandidates.find((item) => toText(item.id) === targetId)
    : null
  if (exactId) {
    return exactId
  }

  // 版本升级后 id 变化：仅用同名候选消歧，且必须恰好命中一条。
  const targetName = toText(target.name)
  const sameName = targetName
    ? safeCandidates.filter((item) => toText(item.name) === targetName)
    : []
  if (sameName.length === 1) {
    return sameName[0]
  }
  if (safeCandidates.length === 1) {
    const candidateName = toText(safeCandidates[0].name)
    // 两侧都有名称却不同 = 另一条规则，宁可不指。
    if (!targetName || !candidateName || targetName === candidateName) {
      return safeCandidates[0]
    }
  }
  return null
}

/**
 * 找到与仓库规则对应的本地规则。
 *
 * 候选先按「来源是这条仓库地址 + 站点地址一致」过滤，再交给 pickMatchingRule 消歧；
 * 同源同站存在多条且无法消歧时返回 null，宁可显示未安装也不误指到本地规则。
 *
 * @param {object} rule 仓库规则
 * @param {string} repoUrl 仓库 index.json 地址
 * @param {Array<object>} localRules 本地规则列表
 * @returns {{ localRule: object, versionMatches: boolean } | null}
 */
export function findLocalMatch(rule, repoUrl, localRules) {
  const site = normalizeSite(rule && rule.siteUrl)
  const url = toText(repoUrl)
  if (!site || !url || !Array.isArray(localRules)) {
    return null
  }
  const expectedSource = `repo:${url}`
  const candidates = localRules.filter((item) => (
    item &&
    typeof item === 'object' &&
    !Array.isArray(item) &&
    item.source === expectedSource &&
    normalizeSite(item.siteUrl) === site
  ))
  const version = toText(rule && rule.version)
  const picked = pickMatchingRule(rule, candidates)
  if (!picked) {
    return null
  }
  return { localRule: picked, versionMatches: toText(picked.version) === version }
}

/** 从服务层生成的中文跳过说明里安全提取规则名与原因，供「校验失败」卡片展示。 */
const SKIPPED_PATTERN = /^第\s*(\d+)\s*条规则(?:「([^」]+)」)?\s*([\s\S]*?)已跳过。?$/

/** 解析一条 skipped 说明；任何异常都回退为原文，保证不漏卡片。 */
export function parseSkipped(message, index) {
  const text = toText(message)
  const matched = SKIPPED_PATTERN.exec(text)
  const number = matched ? Number(matched[1]) : index + 1
  const name = matched && matched[2] ? matched[2] : `第 ${number} 条规则`
  const reason = matched && matched[3] ? toText(matched[3]) : text
  return {
    number,
    name: name || `第 ${number} 条规则`,
    reason: reason || '这条规则未通过校验，已跳过。',
  }
}

/**
 * 把订阅 + 本地缓存 + 本地规则转换成卡片数据。
 *
 * @param {Array<object>} repos repoService.listRepos() 的结果
 * @param {Object<string, object>} caches 仓库地址到本地缓存的映射
 * @param {Array<object>} localRules ruleService.list() 的结果
 * @returns {Array<object>} 规则卡片数据
 */
export function buildMarketItems(repos, caches, localRules) {
  const items = []
  const safeRepos = Array.isArray(repos) ? repos : []
  const safeLocalRules = Array.isArray(localRules) ? localRules : []

  safeRepos.forEach((repo) => {
    const url = toText(repo && repo.url)
    if (!url) {
      return
    }
    const cached = caches && caches[url] ? caches[url] : null
    const source = toText(repo.source) || '用户订阅'
    const author = toText(repo.author) || toText(cached && cached.author)
    const repoName = toText(repo.name) || '未命名仓库'
    const rules = cached && Array.isArray(cached.rules) ? cached.rules : []

    // 同一仓库内按规则 id 去重；无 id 时用稳定索引。绝不按名称去重。
    const seenRuleIds = new Set()
    rules.forEach((rule, index) => {
      if (!rule || typeof rule !== 'object' || Array.isArray(rule)) {
        return
      }
      const ruleId = toText(rule.id)
      if (ruleId) {
        if (seenRuleIds.has(ruleId)) {
          return
        }
        seenRuleIds.add(ruleId)
      }
      const check = ruleService.validate(rule)
      const match = check.ok ? findLocalMatch(rule, url, safeLocalRules) : null
      const state = !check.ok
        ? 'invalid'
        : !match
          ? 'new'
          : match.versionMatches
            ? 'installed'
            : 'updatable'
      items.push({
        key: ruleId ? `rule:${url}:id:${ruleId}` : `rule:${url}:index:${index}`,
        id: ruleId,
        name: toText(rule.name) || '未命名规则',
        version: toText(rule.version) || '未标注',
        siteUrl: toText(rule.siteUrl),
        siteHost: hostnameOf(rule.siteUrl),
        source,
        author,
        repoUrl: url,
        repoName,
        description: toText(rule.description),
        state,
        reason: check.ok ? '' : toText(check.msg),
        localRuleId: match ? toText(match.localRule.id) : '',
        selectors: rule.selectors,
        rawRule: rule,
      })
    })

    const skipped = cached && Array.isArray(cached.skipped) ? cached.skipped : []
    // 重复的跳过说明只展示一次，保留首次出现的原始序号供中文文案使用。
    const seenSkipped = new Set()
    skipped.forEach((message, index) => {
      const text = toText(message)
      if (seenSkipped.has(text)) {
        return
      }
      seenSkipped.add(text)
      const parsed = parseSkipped(text, index)
      items.push({
        key: `skipped:${url}:${index}`,
        id: '',
        name: parsed.name,
        version: '—',
        siteUrl: '',
        siteHost: '站点信息未提供',
        source,
        author,
        repoUrl: url,
        repoName,
        description: '',
        state: 'invalid',
        reason: parsed.reason,
        localRuleId: '',
        selectors: null,
        rawRule: null,
      })
    })
  })

  return items
}

/** 按筛选标签与搜索词过滤；搜索词命中名称、站点、来源、作者或仓库名。 */
export function filterMarketItems(items, filter, query) {
  const term = toText(query).toLocaleLowerCase('zh-CN')
  return (Array.isArray(items) ? items : []).filter((item) => {
    if (filter === 'installed' && item.state !== 'installed') {
      return false
    }
    if (filter === 'updatable' && item.state !== 'updatable') {
      return false
    }
    if (!term) {
      return true
    }
    return [item.name, item.siteUrl, item.siteHost, item.source, item.author, item.repoName]
      .map((value) => toText(value).toLocaleLowerCase('zh-CN'))
      .join(' ')
      .includes(term)
  })
}

/** 统计三个筛选 chip 的数量。 */
export function countMarketStates(items) {
  const safeItems = Array.isArray(items) ? items : []
  let installed = 0
  let updatable = 0
  safeItems.forEach((item) => {
    if (item.state === 'installed') {
      installed += 1
    }
    if (item.state === 'updatable') {
      updatable += 1
    }
  })
  return { total: safeItems.length, installed, updatable }
}

/**
 * 来源脚注：manifest 没有 updatedAt，因此只展示来源与版本，
 * 绝不把 createdAt 伪装成「更新于」。
 */
export function originText(item) {
  return `来源：${toText(item.source) || '用户订阅'} · 版本 ${toText(item.version) || '未标注'}`
}

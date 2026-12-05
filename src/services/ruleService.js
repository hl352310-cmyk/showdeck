import storage from './storage.js'
import { MAX_RULES, STORAGE_KEYS, createDefaultRule, nowIso, validateRule } from '../models/schemas.js'

/**
 * 规则服务：导入、校验、列表、启停、删除。
 * 数据只存浏览器本地，不上传、不联网。
 * 出错时抛带中文 message 的 Error，由页面 try/catch 显示提示。
 */

/** 生成一条规则 ID，避免导入多份相同规则时互相覆盖。 */
function generateRuleId() {
  return `rule_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

/**
 * 从本地读取规则列表，永远返回数组。
 * 损坏的条目直接跳过（其余规则照常可用），避免一条坏数据把页面带崩。
 */
function readRules() {
  const rules = storage.get(STORAGE_KEYS.RULES, [])
  if (!Array.isArray(rules)) {
    return []
  }
  const seen = new Set()
  return rules
    .filter((rule) => {
      const valid = rule !== null && typeof rule === 'object' && !Array.isArray(rule) &&
        typeof rule.id === 'string' && rule.id !== ''
      if (!valid) {
        console.warn('已跳过一条损坏的本地规则，其余规则不受影响。')
      }
      return valid
    })
    .map((rule) => ({
      ...rule,
      name: typeof rule.name === 'string' ? rule.name : '未命名规则',
      siteUrl: typeof rule.siteUrl === 'string' ? rule.siteUrl : '',
    }))
    .filter((rule) => {
      // 旧数据或手工改坏的存储里可能出现重复 id：不去掉会让启停 / 删除写错条目。
      if (seen.has(rule.id)) {
        console.warn('已跳过一条 id 重复的本地规则，其余规则不受影响。')
        return false
      }
      seen.add(rule.id)
      return true
    })
}

/** 把规则列表写回本地；存储不可用时抛出中文错误，交给页面提示。 */
function writeRules(rules) {
  if (!storage.set(STORAGE_KEYS.RULES, rules)) {
    throw new Error('规则保存失败，请检查浏览器存储设置后重试。')
  }
  return true
}

/** 用默认字段补齐用户粘贴的 JSON，缺哪组选择器就补哪组。 */
function normalizeRule(raw) {
  const defaults = createDefaultRule()
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return defaults
  }

  const rawSelectors =
    raw.selectors !== null && typeof raw.selectors === 'object' && !Array.isArray(raw.selectors)
      ? raw.selectors
      : {}

  const mergeGroup = (groupName, defaultGroup) => {
    const group = rawSelectors[groupName]
    const extra = group !== null && typeof group === 'object' && !Array.isArray(group) ? group : {}
    return { ...defaultGroup, ...extra }
  }

  return {
    ...defaults,
    ...raw,
    selectors: {
      search: mergeGroup('search', defaults.selectors.search),
      detail: mergeGroup('detail', defaults.selectors.detail),
      play: mergeGroup('play', defaults.selectors.play),
    },
  }
}

/** 读取全部规则。 */
export function list() {
  return readRules()
}

/** 校验一条规则，返回 { ok, msg }。 */
export function validate(rule) {
  return validateRule(rule)
}

/**
 * 从 JSON 文本导入一条规则，成功返回补齐后的 Rule。
 * JSON 解析失败、校验失败、规则已满时抛中文 Error，且不会写入本地。
 */
export function importFromJson(text) {
  if (typeof text !== 'string' || text.trim() === '') {
    throw new Error('请先粘贴规则 JSON 内容。')
  }

  let raw
  try {
    raw = JSON.parse(text)
  } catch (error) {
    throw new Error('JSON 格式不正确，请检查括号、逗号和引号后重试。')
  }

  const existing = readRules()
  if (existing.length >= MAX_RULES) {
    throw new Error(`最多只能导入 ${MAX_RULES} 条规则，请先删除不需要的规则。`)
  }

  const rule = normalizeRule(raw)

  // id 缺失或与已有规则重复时，重新生成，避免覆盖已有规则
  if (typeof rule.id !== 'string' || rule.id.trim() === '' || existing.some((item) => item.id === rule.id)) {
    rule.id = generateRuleId()
  }
  rule.name = typeof rule.name === 'string' ? rule.name.trim() : ''
  rule.siteUrl = typeof rule.siteUrl === 'string' ? rule.siteUrl.trim() : ''
  rule.enabled = rule.enabled !== false
  rule.createdAt = typeof rule.createdAt === 'string' && rule.createdAt ? rule.createdAt : nowIso()

  const check = validate(rule)
  if (!check.ok) {
    throw new Error(check.msg)
  }

  writeRules([...existing, rule])
  return rule
}

/**
 * 导入单条或多条规则（数组来自「导出全部」文件）。
 * 每条都复用 importFromJson 的 normalize + 校验 + 中文错误；
 * 批量导入前检查 5 条上限，中途失败会恢复到导入前的规则，不留半截数据。
 */
export function importAnyFromJson(text) {
  if (typeof text !== 'string' || text.trim() === '') {
    throw new Error('请先粘贴规则 JSON 内容，或选择 .json 文件。')
  }

  let raw
  try {
    raw = JSON.parse(text)
  } catch (error) {
    throw new Error('JSON 格式不正确，请检查括号、逗号和引号后重试。')
  }

  if (!Array.isArray(raw)) {
    return [importFromJson(text)]
  }
  if (raw.length === 0) {
    throw new Error('文件里没有规则，请选择包含规则的文件。')
  }

  const existing = readRules()
  if (existing.length + raw.length > MAX_RULES) {
    throw new Error(
      `最多只能保存 ${MAX_RULES} 条规则，当前已有 ${existing.length} 条，` +
        `本次要导入 ${raw.length} 条，请先删除不需要的规则。`,
    )
  }

  const imported = []
  try {
    for (const item of raw) {
      imported.push(importFromJson(JSON.stringify(item)))
    }
  } catch (error) {
    // 尽量恢复原状；存储本身不可用时，页面会收到中文错误且不会误以为导入成功
    writeRules(existing)
    throw new Error(`批量导入失败：${error.message || '请检查文件内容。'} 已恢复到导入前的规则。`)
  }
  return imported
}

/**
 * 把补丁合并到已有规则：顶层字段逐项覆盖，三组选择器按字段粒度合并。
 * 这样「只改 siteUrl」或「只改某个选择器」都不会丢掉其它字段。
 */
function mergeRulePatch(existing, patch) {
  const existingSelectors =
    existing.selectors !== null && typeof existing.selectors === 'object' && !Array.isArray(existing.selectors)
      ? existing.selectors
      : {}
  const patchSelectors =
    patch.selectors !== null && typeof patch.selectors === 'object' && !Array.isArray(patch.selectors)
      ? patch.selectors
      : {}

  const selectors = {}
  for (const group of ['search', 'detail', 'play']) {
    const base = existingSelectors[group]
    const extra = patchSelectors[group]
    const baseObject = base !== null && typeof base === 'object' && !Array.isArray(base) ? base : {}
    const extraObject = extra !== null && typeof extra === 'object' && !Array.isArray(extra) ? extra : {}
    selectors[group] = { ...baseObject, ...extraObject }
  }

  return normalizeRule({ ...existing, ...patch, selectors })
}

/**
 * 更新一条已有规则（支持完整对象或局部补丁）。
 * id、createdAt 与来源标识保持不变，避免编辑后覆盖别的规则或丢失来源。
 * 校验失败时抛中文 Error，且不写入本地。
 */
export function update(id, nextData) {
  if (typeof id !== 'string' || id.trim() === '') {
    throw new Error('没有找到这条规则，可能已经被删除了。')
  }
  if (nextData === null || typeof nextData !== 'object' || Array.isArray(nextData)) {
    throw new Error('规则内容必须是一个 JSON 对象。')
  }

  const rules = readRules()
  const index = rules.findIndex((rule) => rule.id === id)
  if (index === -1) {
    throw new Error('没有找到这条规则，可能已经被删除了。')
  }

  const merged = mergeRulePatch(rules[index], nextData)
  merged.id = id
  merged.createdAt = typeof rules[index].createdAt === 'string' && rules[index].createdAt
    ? rules[index].createdAt
    : nowIso()
  // 内置模板启用后仍保留来源标识，编辑操作不会把它变成「自定义」
  if (typeof rules[index].source === 'string') {
    merged.source = rules[index].source
  } else {
    delete merged.source
  }
  merged.name = typeof merged.name === 'string' ? merged.name.trim() : ''
  merged.siteUrl = typeof merged.siteUrl === 'string' ? merged.siteUrl.trim() : ''

  const check = validate(merged)
  if (!check.ok) {
    throw new Error(check.msg)
  }

  const nextRules = [...rules]
  nextRules[index] = merged
  writeRules(nextRules)
  return merged
}

/**
 * 从 JSON 文本更新一条规则，成功返回更新后的 Rule。
 * JSON 解析失败、校验失败时抛中文 Error，绝不写入本地。
 */
export function updateFromJson(id, text) {
  if (typeof text !== 'string' || text.trim() === '') {
    throw new Error('请先填写规则 JSON 内容。')
  }
  let raw
  try {
    raw = JSON.parse(text)
  } catch (error) {
    throw new Error('JSON 格式不正确，请检查括号、逗号和引号后重试。')
  }
  return update(id, raw)
}

/** team-lead 指定的更新入口名：与 update 完全等价，接受完整对象或局部补丁。 */
export const updateRule = update

/** 切换某条规则的启用状态，返回更新后的规则。 */
export function toggle(id) {
  const rules = readRules()
  const index = rules.findIndex((rule) => rule.id === id)
  if (index === -1) {
    throw new Error('没有找到这条规则，可能已经被删除了。')
  }
  // 与列表 / 搜索端的口径一致：只有显式 false 才算停用。
  // 老数据可能没有 enabled 字段，直接取反会把「点击停用」变成继续启用。
  const wasEnabled = rules[index].enabled !== false
  const updated = { ...rules[index], enabled: !wasEnabled }
  rules[index] = updated
  writeRules(rules)
  return updated
}

/** 删除一条规则。 */
export function remove(id) {
  const rules = readRules()
  const next = rules.filter((rule) => rule.id !== id)
  if (next.length === rules.length) {
    throw new Error('没有找到这条规则，可能已经被删除了。')
  }
  writeRules(next)
}

const ruleService = {
  importFromJson,
  importAnyFromJson,
  updateRule,
  update,
  updateFromJson,
  list,
  toggle,
  remove,
  validate,
}
export default ruleService

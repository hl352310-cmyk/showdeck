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

/** 切换某条规则的启用状态，返回更新后的规则。 */
export function toggle(id) {
  const rules = readRules()
  const index = rules.findIndex((rule) => rule.id === id)
  if (index === -1) {
    throw new Error('没有找到这条规则，可能已经被删除了。')
  }
  const updated = { ...rules[index], enabled: !rules[index].enabled }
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

const ruleService = { importFromJson, list, toggle, remove, validate }
export default ruleService

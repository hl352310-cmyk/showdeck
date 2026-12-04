import { BUILTIN_TEMPLATES } from '../data/builtinTemplates.js'
import {
  BUILTIN_RULE_NAME_SUFFIX,
  BUILTIN_RULE_SOURCE,
  validateRule,
} from '../models/schemas.js'
import ruleService from './ruleService.js'

/**
 * 内置模板服务：本地读取、校验、复制启用。
 * 模板是只读静态数据，绝不写回 localStorage；只有「启用」才生成一条普通用户规则。
 */

export const TEMPLATE_LOAD_ERROR =
  '内置模板读取失败，暂时无法显示。你仍可在下方导入自己的规则，已有数据不受影响。'

/**
 * 读取并校验内置模板，永远返回 { templates, error }。
 * 个别模板损坏时只跳过那一条，其余模板和用户规则照常可用，页面不会白屏。
 */
export function listTemplates() {
  if (!Array.isArray(BUILTIN_TEMPLATES)) {
    return { templates: [], error: TEMPLATE_LOAD_ERROR }
  }

  const templates = []
  let invalidCount = 0
  for (const template of BUILTIN_TEMPLATES) {
    const check = validateRule(template)
    if (check.ok) {
      templates.push(template)
    } else {
      invalidCount += 1
      console.warn('已跳过一条损坏的内置模板：', check.msg)
    }
  }

  if (invalidCount > 0) {
    return {
      templates,
      error: `${invalidCount} 条内置模板内容异常，已跳过；其余模板与你的规则不受影响。`,
    }
  }
  return { templates, error: '' }
}

/**
 * 把一条模板复制成普通用户规则并启用。
 * 复用 ruleService.importFromJson：校验、5 条上限、中文错误提示全部沿用现有能力。
 * 仅用于界面展示的 description / fieldNotes 不会写进用户规则。
 */
export function enableTemplate(template) {
  const check = validateRule(template)
  if (!check.ok) {
    throw new Error('模板内容异常，暂时无法启用，请刷新页面后重试。')
  }

  const { description, fieldNotes, ...ruleData } = template
  // 清空 id，让 ruleService 重新生成，避免与用户已有规则冲突
  ruleData.id = ''
  ruleData.name = `${template.name}${BUILTIN_RULE_NAME_SUFFIX}`
  ruleData.enabled = true
  ruleData.source = BUILTIN_RULE_SOURCE

  return ruleService.importFromJson(JSON.stringify(ruleData))
}

/** 判断一条已导入规则是否来自内置模板。 */
export function isBuiltinRule(rule) {
  return Boolean(rule) && rule.source === BUILTIN_RULE_SOURCE
}

const builtinTemplateService = { listTemplates, enableTemplate, isBuiltinRule }
export default builtinTemplateService

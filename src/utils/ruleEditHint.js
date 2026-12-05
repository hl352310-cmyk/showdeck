/**
 * 规则编辑框里的体检建议文案。
 *
 * 从体检面板「去修改」跳回规则页时，会带一个建议字段；手动编辑另一条规则时
 * 不能沿用上一条的建议，否则会把用户引到错误的字段。这里把文案生成收敛成纯函数，
 * 页面在展开和取消编辑时统一调用，空字段直接返回空串。
 */

/** 把任意值收敛成可读的字段名；空值与非字符串都不生成提示。 */
export function cleanFixTarget(value) {
  return typeof value === 'string' ? value.trim() : ''
}

/**
 * 生成编辑框上方的中文建议；没有建议字段时返回空串。
 * @param {string} fixTarget 体检建议检查的字段名
 * @returns {string} 只读提示文案
 */
export function describeFixTargetHint(fixTarget) {
  const field = cleanFixTarget(fixTarget)
  return field
    ? `体检建议：请优先检查 JSON 中的「${field}」字段，改完保存后可重新体检。`
    : ''
}

const ruleEditHint = { cleanFixTarget, describeFixTargetHint }
export default ruleEditHint

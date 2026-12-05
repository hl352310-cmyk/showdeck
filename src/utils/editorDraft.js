/**
 * 规则编辑器表单的纯判定工具。
 *
 * 「载入示例」会整份覆盖表单；用户填到一半时误点会丢失输入。
 * 这里用纯函数判断是否值得二次确认，方便在 node:test 里覆盖边界值。
 */

/** 任意值转成用于比较的 trimmed 字符串；非字符串按空处理。 */
function comparable(value) {
  return typeof value === 'string' ? value.trim() : ''
}

/** 表单字段缺失表示「没填过」，不能因为默认值非空就误判为脏表单。 */
function differs(current, empty) {
  if (current === undefined || current === null) {
    return false
  }
  return comparable(current) !== comparable(empty)
}

/**
 * 判断当前表单是否已有用户输入（与空白表单不同）。
 * 只比较表单里真实存在的字段；字段缺失视为空，不会把空白表单误判成已填写。
 */
export function isEditorFormDirty(form, emptyForm) {
  const current = form && typeof form === 'object' && !Array.isArray(form) ? form : {}
  const empty = emptyForm && typeof emptyForm === 'object' && !Array.isArray(emptyForm) ? emptyForm : {}
  const basics = ['name', 'siteUrl', 'description', 'version']
  if (basics.some((key) => differs(current[key], empty[key]))) {
    return true
  }
  const groups = ['search', 'detail', 'play']
  return groups.some((group) => {
    const currentGroup = current.selectors && typeof current.selectors === 'object'
      ? current.selectors[group]
      : null
    const emptyGroup = empty.selectors && typeof empty.selectors === 'object'
      ? empty.selectors[group]
      : null
    const keys = new Set([
      ...Object.keys(currentGroup && typeof currentGroup === 'object' ? currentGroup : {}),
      ...Object.keys(emptyGroup && typeof emptyGroup === 'object' ? emptyGroup : {}),
    ])
    return Array.from(keys).some((key) => differs(
      currentGroup && typeof currentGroup === 'object' ? currentGroup[key] : undefined,
      emptyGroup && typeof emptyGroup === 'object' ? emptyGroup[key] : '',
    ))
  })
}

/**
 * 「载入示例」的中文提示：已填写且未确认时要求再点一次；确认态说明会覆盖。
 * 返回空串表示可以直接载入。
 */
export function describeSampleLoad(dirty, confirming) {
  if (confirming) {
    return '再点一次「载入示例」将覆盖你填写的内容。'
  }
  return dirty ? '表单已有内容，再点一次「载入示例」才会覆盖，避免误点丢失填写。' : ''
}

/**
 * 「测试解析」按钮在没粘贴 HTML 时的禁用原因。
 * 按钮旁虽有静态说明，但读屏用户点不动按钮时仍需要一条直接关联的原因。
 */
export function describePreviewTestDisabled(htmlReady) {
  return htmlReady ? '' : '请先粘贴一段 HTML 再测试解析。'
}

const editorDraft = { isEditorFormDirty, describeSampleLoad, describePreviewTestDisabled }
export default editorDraft

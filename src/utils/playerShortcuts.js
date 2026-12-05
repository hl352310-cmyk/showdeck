/**
 * 播放器快捷键的焦点守卫：只在前台没有可交互控件接管键盘时处理快捷键。
 *
 * 焦点在按钮 / 链接 / 输入框时，空格与回车属于控件本身的操作；
 * 若此时仍执行播放快捷键，会出现「点倍速按钮同时暂停」之类的双重响应。
 * 修饰键组合留给浏览器与读屏软件，不做劫持。
 */

const BLOCKED_TAGS = new Set(['input', 'textarea', 'select', 'button', 'a', 'option'])
// 播放器浮层里还有开关、复选、选项卡等自定义控件（用 div + role 实现），
// 它们的空格 / 方向键同样属于控件本身，不能同时触发播放快捷键。
const BLOCKED_ROLES = new Set([
  'button', 'link', 'slider', 'combobox', 'textbox',
  'checkbox', 'radio', 'switch', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'spinbutton',
  // 搜索框、树形列表与表格单元格同样有自己的键盘操作，不能与播放器快捷键抢按键。
  'searchbox', 'tree', 'treeitem', 'grid', 'gridcell', 'row', 'table',
])

/** @param {object} event keydown 事件（测试中可以传普通对象） */
export function shouldHandlePlayerShortcut(event) {
  if (!event || event.altKey || event.ctrlKey || event.metaKey) {
    return false
  }
  const target = event.target
  if (!target) {
    return true
  }
  if (target.isContentEditable) {
    return false
  }
  const tag = String(target.tagName || '').toLowerCase()
  if (BLOCKED_TAGS.has(tag)) {
    return false
  }
  const role = typeof target.getAttribute === 'function' ? target.getAttribute('role') : ''
  return !BLOCKED_ROLES.has(String(role || '').toLowerCase())
}

export default { shouldHandlePlayerShortcut }

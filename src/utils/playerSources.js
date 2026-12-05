/**
 * 播放器多来源切换的纯文案规则。
 * 切换期间所有来源按钮都会被禁用，必须把「正在切换」说清楚，
 * 否则读屏用户只会遇到一组点不动的按钮。
 */

/**
 * @param {boolean} switching 是否正在切换来源
 * @param {number} count 来源数量
 * @returns {string} 中文提示；不需要展示时返回空串
 */
export function describeSourceSwitch(switching, count) {
  if (switching) {
    return '正在切换来源，请稍候…'
  }
  if (Number(count) > 1) {
    return '由你启用的规则提供，切换后重新解析播放地址'
  }
  return ''
}

const playerSources = { describeSourceSwitch }
export default playerSources

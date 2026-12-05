/**
 * 状态提示自动消失的纯判定规则。
 * 抽成无 DOM 依赖的小工具，方便在 node:test 里覆盖计时边界。
 */

/**
 * 是否启动 / 保持自动消失倒计时。
 * 空状态与警告需要用户主动处理，不自动消失；暂停（悬停或焦点在内）时挂起计时。
 */
export function shouldAutoDismiss(options = {}) {
  const {
    autoDismiss = false,
    isEmpty = false,
    variant = 'info',
    dismissed = false,
    paused = false,
  } = options !== null && typeof options === 'object' ? options : {}
  return Boolean(autoDismiss) && !isEmpty && variant !== 'warning' && !dismissed && !paused
}

/**
 * 暂停期间的淡出状态：必须回到「未淡出」。
 * 否则用户在淡出的 120ms 内悬停，计时被清掉但元素一直停在半透明，
 * 直到下一次文案变化才恢复。
 */
export function leavingAfterPause(paused, leaving) {
  return paused ? false : Boolean(leaving)
}

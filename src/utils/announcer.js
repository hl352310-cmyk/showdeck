/**
 * 全局无障碍播报器。
 *
 * App.jsx 在应用根部渲染两块视觉隐藏的 live region：
 * - polite：状态变化、操作成功、结果数，由 announceStatus 写入；
 * - assertive：仅阻断性错误，由 announceError 写入。
 *
 * 这样全站只有一处 role="alert"，避免同屏多条 alert 互相抢读。
 * 写入前先清空、下一帧再赋值，保证同一段文字连续出现也能被重新播报。
 */

const REGION_IDS = {
  polite: 'app-live-polite',
  assertive: 'app-live-assertive',
}

/**
 * 向指定 live region 写入文本。
 * @param {'polite'|'assertive'} region 区域名
 * @param {string} text 要播报的中文文本
 * @returns {void}
 */
function writeRegion(region, text) {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return
  }
  const node = document.getElementById(REGION_IDS[region])
  if (!node) {
    return
  }
  const message = typeof text === 'string' ? text.trim() : ''
  if (!message) {
    return
  }
  node.textContent = ''
  window.requestAnimationFrame(() => {
    if (node.isConnected) {
      node.textContent = message
    }
  })
}

/** 播报非阻断状态 / 成功 / 结果数。 */
export function announceStatus(text) {
  writeRegion('polite', text)
}

/** 播报阻断性错误（全站唯一的 assertive 来源）。 */
export function announceError(text) {
  writeRegion('assertive', text)
}

/** 清空两块区域，用于页面离开等需要静默的场景。 */
export function clearAnnouncements() {
  if (typeof document === 'undefined') {
    return
  }
  Object.values(REGION_IDS).forEach((id) => {
    const node = document.getElementById(id)
    if (node) {
      node.textContent = ''
    }
  })
}

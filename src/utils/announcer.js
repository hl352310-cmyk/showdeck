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

/** 每个区域独立的写入序号；回调执行时只有序号仍是最新才允许写入。 */
const writeTokens = {
  polite: 0,
  assertive: 0,
}

/**
 * 安排延迟写入：前台且有 rAF 时跟随渲染帧；后台标签页或无 rAF 时用 0ms 定时器兜底，
 * 避免后台标签页 rAF 暂停导致播报永久丢失。
 * @param {Function} callback 实际写入文本的回调
 * @returns {void}
 */
function scheduleWrite(callback) {
  const doc = typeof document === 'undefined' ? null : document
  const win = typeof window === 'undefined' ? null : window
  const hidden = Boolean(doc && doc.visibilityState === 'hidden')
  const canUseRaf = Boolean(win && !hidden && typeof win.requestAnimationFrame === 'function')
  if (canUseRaf) {
    win.requestAnimationFrame(callback)
  } else {
    setTimeout(callback, 0)
  }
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
  // 每次播报都递增序号，过期回调据此自动失效，防止旧文案覆盖新文案。
  const token = writeTokens[region] + 1
  writeTokens[region] = token

  const node = document.getElementById(REGION_IDS[region])
  if (!node) {
    return
  }
  const message = typeof text === 'string' ? text.trim() : ''
  if (!message) {
    return
  }
  node.textContent = ''
  scheduleWrite(() => {
    // 序号仍是最新且节点仍在文档中才写入，否则放弃这次过期播报。
    if (writeTokens[region] !== token || !node.isConnected) {
      return
    }
    node.textContent = message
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
  // 先递增两个区域的序号，取消所有尚未执行的写入回调，再清空文本。
  Object.keys(writeTokens).forEach((region) => {
    writeTokens[region] += 1
  })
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

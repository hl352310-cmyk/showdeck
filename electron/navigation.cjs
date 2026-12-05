'use strict'

/**
 * Electron 窗口导航判定（纯函数，便于离线单测）。
 *
 * 本地页面只允许停留在自己的 http://127.0.0.1:<随机端口> origin；
 * 外部 http(s) 链接交给系统浏览器，其它协议一律拒绝，避免页面被诱导
 * 跳到 file: / javascript: 等位置。本模块不做任何网络请求。
 */

const SAFE_PROTOCOLS = new Set(['http:', 'https:'])

/** 已知 Chromium 加载错误码对应的中文解释；未知码只显示数字，不回显英文原文。 */
const LOAD_ERROR_HINTS = new Map([
  [-6, '页面文件不存在或已损坏'],
  [-102, '本地服务没有启动或已退出'],
  [-105, '本地服务地址无法解析'],
  [-324, '页面请求被安全软件拦截'],
])

/**
 * 判定一次导航的处置方式。
 * @param {string} currentUrl 当前本地页面地址（用于确定允许的 origin）
 * @param {string} targetUrl 目标地址
 * @returns {{ action: 'allow'|'external'|'deny', url: string, reason: string }}
 */
function classifyNavigation(currentUrl, targetUrl) {
  let origin = ''
  try {
    const current = new URL(currentUrl)
    if (!SAFE_PROTOCOLS.has(current.protocol)) {
      return { action: 'deny', url: '', reason: '当前页面地址不安全' }
    }
    origin = current.origin
  } catch (error) {
    return { action: 'deny', url: '', reason: '当前页面地址格式不正确' }
  }

  let target
  try {
    target = new URL(targetUrl)
  } catch (error) {
    return { action: 'deny', url: '', reason: '目标地址格式不正确' }
  }
  if (!SAFE_PROTOCOLS.has(target.protocol)) {
    return { action: 'deny', url: '', reason: '只支持 http 或 https 链接' }
  }
  if (target.origin === origin) {
    return { action: 'allow', url: target.href, reason: '站内导航' }
  }
  return { action: 'external', url: target.href, reason: '外部链接' }
}

/** 把加载失败原因转成中文提示，不把 Chromium 的英文错误文案显示给用户。 */
function formatLoadFailure(errorCode) {
  const code = Number(errorCode)
  const hint = Number.isFinite(code) ? LOAD_ERROR_HINTS.get(code) : ''
  return `页面加载失败：${hint ? `${hint}。` : ''}请检查本地服务是否被安全软件拦截，或重启应用后重试。${Number.isFinite(code) ? `（错误码 ${code}）` : ''}`
}

module.exports = { classifyNavigation, formatLoadFailure }

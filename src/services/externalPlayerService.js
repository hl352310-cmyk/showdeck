import { validateMediaUrl } from '../utils/mediaUrl.js'

/**
 * 外部播放器服务：只把已经过安全校验的 http(s) 直链交给本机播放器。
 *
 * - 优先用 window.open(videoUrl) 交给系统默认播放器；
 * - 可选 potplayer:// / vlc:// 协议链接，是否生效完全取决于本机是否安装；
 * - 不构造 file://、不传本地路径、不联网下载、不收集任何数据。
 */

export const EXTERNAL_PLAYERS = [
  { id: 'default', label: '系统默认播放器', hint: '将使用本机默认播放器打开该视频地址。' },
  { id: 'potplayer', label: 'PotPlayer', hint: '本机安装 PotPlayer 时会自动调起；未安装则不会播放。' },
  { id: 'vlc', label: 'VLC', hint: '本机安装 VLC 时会自动调起；未安装则不会播放。' },
]

/**
 * 构造外部播放器目标链接。
 * @param {string} videoUrl 已校验的视频直链
 * @param {'default'|'potplayer'|'vlc'} mode 打开方式
 * @param {string} subtitleUrl 可选的字幕直链（校验不通过则忽略）
 * @returns {string} 目标链接；视频地址不安全时返回空串，绝不生成空协议链接
 */
export function buildTargetUrl(videoUrl, mode, subtitleUrl = '') {
  const checkedVideo = validateMediaUrl(videoUrl)
  if (!checkedVideo.ok) {
    return ''
  }
  const safeVideo = checkedVideo.url
  const checkedSub = validateMediaUrl(subtitleUrl)
  const safeSub = checkedSub.ok ? checkedSub.url : ''

  if (mode === 'potplayer') {
    // PotPlayer 深链：potplayer://视频地址 /sub="字幕地址"
    return `potplayer://${safeVideo}${safeSub ? ` /sub="${safeSub}"` : ''}`
  }
  if (mode === 'vlc') {
    // VLC 深链：vlc://<编码后的视频地址>，字幕参数用 :sub-file=
    return `vlc://${encodeURIComponent(safeVideo)}${safeSub ? ` :sub-file=${encodeURIComponent(safeSub)}` : ''}`
  }
  return safeVideo
}

/**
 * 在外部播放器打开当前视频。
 * @returns {{ ok: boolean, message: string }} 中文结果提示
 */
export function openExternally(videoUrl, mode = 'default', subtitleUrl = '') {
  const checked = validateMediaUrl(videoUrl)
  if (!checked.ok) {
    return { ok: false, message: '当前播放地址不符合安全要求，已禁止在外部播放器打开。' }
  }

  const selected = EXTERNAL_PLAYERS.find((player) => player.id === mode) || EXTERNAL_PLAYERS[0]
  const target = buildTargetUrl(checked.url, selected.id, subtitleUrl)
  try {
    // noopener/noreferrer 同时阻断反向脚本访问与来源地址泄露；
    // 返回值可能为 null（协议未注册或被拦截），不据此判定失败，避免误报。
    window.open(target, '_blank', 'noopener,noreferrer')
    if (selected.id === 'default') {
      return { ok: true, message: '已请求用本机默认播放器打开视频地址。' }
    }
    return { ok: true, message: `已尝试调起 ${selected.label}；本机未安装时不会播放。` }
  } catch (error) {
    return { ok: false, message: '无法打开外部播放器，请检查浏览器设置后重试。' }
  }
}

/**
 * 外部播放器菜单是否应当显示。
 * 切集或地址失效时控件会被临时禁用；若只靠渲染层 &&，open 状态会残留，
 * 等地址恢复后旧菜单突然弹出，用户会以为刚点过「选择外部播放器」。
 */
export function shouldShowExternalMenu(open, disabled) {
  return Boolean(open) && !Boolean(disabled)
}

const externalPlayerService = { EXTERNAL_PLAYERS, buildTargetUrl, openExternally, shouldShowExternalMenu }
export default externalPlayerService

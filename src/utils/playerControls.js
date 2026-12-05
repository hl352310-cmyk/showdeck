/**
 * 播放器控件自动隐藏的判定（纯函数，供页面与测试共用）。
 *
 * 播放中指针静止一段时间后可以淡出控件；但只要键盘焦点还在控件里，
 * 就必须保持可见——否则用户按 Tab 调音量时，正在操作的按钮会突然消失。
 * 错误态、暂停态、无播放地址以及「减少动态效果」同样不自动隐藏。
 */
export function canAutoHideControls({
  focusWithin = false,
  playing = false,
  error = '',
  playUrl = '',
  reduceMotion = false,
} = {}) {
  return Boolean(playUrl) && Boolean(playing) && !error && !reduceMotion && !focusWithin
}

const playerControls = { canAutoHideControls }
export default playerControls

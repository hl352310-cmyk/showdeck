import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { canAutoHideControls } from '../src/utils/playerControls.js'

describe('播放器控件自动隐藏判定', () => {
  it('播放中、有地址、无错误且焦点在外时可以自动隐藏', () => {
    assert.equal(canAutoHideControls({ playing: true, playUrl: 'https://example.com/a.mp4' }), true)
  })

  it('焦点在控件内部时保持可见', () => {
    assert.equal(canAutoHideControls({
      playing: true,
      playUrl: 'https://example.com/a.mp4',
      focusWithin: true,
    }), false)
  })

  it('暂停、错误、无地址、减少动态效果时都不隐藏', () => {
    const base = { playing: true, playUrl: 'https://example.com/a.mp4' }
    assert.equal(canAutoHideControls({ ...base, playing: false }), false)
    assert.equal(canAutoHideControls({ ...base, error: '视频加载失败' }), false)
    assert.equal(canAutoHideControls({ ...base, playUrl: '' }), false)
    assert.equal(canAutoHideControls({ ...base, reduceMotion: true }), false)
  })

  it('空参数与脏数据安静降级为不隐藏', () => {
    assert.equal(canAutoHideControls(), false)
    assert.equal(canAutoHideControls({ playing: 'yes', playUrl: 1 }), true)
  })
})

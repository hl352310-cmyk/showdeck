import { describe, it, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildTargetUrl,
  openExternally,
  shouldShowExternalMenu,
  EXTERNAL_PLAYERS,
} from '../src/services/externalPlayerService.js'

describe('shouldShowExternalMenu', () => {
  it('只在展开且未禁用时显示菜单', () => {
    assert.equal(shouldShowExternalMenu(true, false), true)
    assert.equal(shouldShowExternalMenu(true, true), false)
    assert.equal(shouldShowExternalMenu(false, false), false)
    assert.equal(shouldShowExternalMenu(false, true), false)
  })

  it('缺失状态按收起处理，不弹出旧菜单', () => {
    assert.equal(shouldShowExternalMenu(null, undefined), false)
    assert.equal(shouldShowExternalMenu(undefined, false), false)
  })
})

const originalWindow = globalThis.window
const CHINESE = /[\u4e00-\u9fff]/
const SAFE_VIDEO = 'https://cdn.example.com/show/s1e1.mp4'
const SAFE_SUB = 'https://cdn.example.com/sub/title.vtt'

let opened

beforeEach(() => {
  opened = []
  globalThis.window = {
    open: (...args) => {
      opened.push(args)
      return null
    },
  }
})

afterEach(() => {
  if (originalWindow === undefined) {
    delete globalThis.window
  } else {
    globalThis.window = originalWindow
  }
})

describe('外部播放器目标链接', () => {
  it('默认方式只返回校验后的 http(s) 直链', () => {
    assert.equal(buildTargetUrl(SAFE_VIDEO, 'default'), SAFE_VIDEO)
    assert.equal(buildTargetUrl('  https://cdn.example.com/a.mp4  ', 'default'), 'https://cdn.example.com/a.mp4')
  })

  it('PotPlayer 带字幕参数，VLC 对视频与字幕分别编码', () => {
    assert.equal(
      buildTargetUrl(SAFE_VIDEO, 'potplayer', SAFE_SUB),
      `potplayer://${SAFE_VIDEO} /sub="${SAFE_SUB}"`,
    )
    assert.equal(
      buildTargetUrl(SAFE_VIDEO, 'vlc', SAFE_SUB),
      `vlc://${encodeURIComponent(SAFE_VIDEO)} :sub-file=${encodeURIComponent(SAFE_SUB)}`,
    )
  })

  it('地址不安全时三种方式都返回空串，不再生成空协议链接', () => {
    const unsafe = [
      '',
      '   ',
      'file:///C:/movie.mp4',
      'javascript:alert(1)',
      'http://127.0.0.1/a.mp4',
      'https://192.168.1.1/a.mp4',
      'https://user:pass@cdn.example.com/a.mp4',
      'https://metadata.google.internal/latest/meta-data',
    ]
    for (const value of unsafe) {
      for (const mode of ['default', 'potplayer', 'vlc', 'unknown']) {
        assert.equal(buildTargetUrl(value, mode), '', `${value} / ${mode}`)
        assert.equal(buildTargetUrl(value, mode, SAFE_SUB), '', `${value} / ${mode} + 字幕`)
      }
    }
    assert.equal(buildTargetUrl(undefined, 'potplayer'), '')
  })

  it('字幕地址不安全时静默忽略，视频仍可打开', () => {
    for (const mode of ['default', 'potplayer', 'vlc']) {
      const target = buildTargetUrl(SAFE_VIDEO, mode, 'file:///C:/sub.vtt')
      assert.equal(target, buildTargetUrl(SAFE_VIDEO, mode))
    }
  })

  it('未知方式回退到系统默认播放器', () => {
    assert.equal(buildTargetUrl(SAFE_VIDEO, 'unknown'), SAFE_VIDEO)
  })
})

describe('外部播放器打开结果', () => {
  it('打开时带 noopener/noreferrer，并给出中文反馈', () => {
    const result = openExternally(SAFE_VIDEO, 'default', SAFE_SUB)
    assert.equal(result.ok, true)
    assert.match(result.message, CHINESE)
    assert.equal(opened.length, 1)
    assert.deepEqual(opened[0], [SAFE_VIDEO, '_blank', 'noopener,noreferrer'])
  })

  it('本机播放器未注册时不误报失败', () => {
    for (const player of EXTERNAL_PLAYERS.filter((item) => item.id !== 'default')) {
      const result = openExternally(SAFE_VIDEO, player.id)
      assert.equal(result.ok, true)
      assert.ok(result.message.includes(player.label))
      assert.match(result.message, CHINESE)
    }
  })

  it('不安全的视频地址被拒绝，不调用 window.open', () => {
    for (const value of ['http://localhost/a.mp4', 'file:///C:/movie.mp4', '', null]) {
      const result = openExternally(value, 'potplayer')
      assert.equal(result.ok, false)
      assert.match(result.message, CHINESE)
    }
    assert.equal(opened.length, 0)
  })

  it('浏览器阻止打开时给出中文提示，不抛异常', () => {
    globalThis.window.open = () => { throw new Error('blocked') }
    const result = openExternally(SAFE_VIDEO)
    assert.equal(result.ok, false)
    assert.match(result.message, CHINESE)
  })
})

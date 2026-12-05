import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8')
const countCalls = (source) => (source.match(/announceStatus\(/g) || []).length

/**
 * 全局 polite live region 连写两次时前一句会被覆盖。播放器浮层只保留
 * 本地输入校验的播报，操作结果必须由 PlayerPage 单点播报。
 */
describe('播放器读屏播报归属守护', () => {
  it('字幕与弹幕浮层不再重复播报操作结果', () => {
    const subtitle = read('src/components/SubtitleControls.jsx')
    const danmaku = read('src/components/DanmakuControls.jsx')
    assert.ok(countCalls(subtitle) <= 1, '字幕浮层最多只保留输入校验播报')
    assert.ok(countCalls(danmaku) <= 1, '弹幕浮层最多只保留输入校验播报')
    assert.match(subtitle, /读屏由播放器统一播报/)
    assert.match(danmaku, /读屏统一由播放器播报|播放器会带上具体屏蔽词播报/)
  })

  it('字幕与弹幕的就地错误不再自带 live region，避免与全局播报重复', () => {
    for (const file of ['src/components/SubtitleControls.jsx', 'src/components/DanmakuControls.jsx']) {
      assert.doesNotMatch(
        read(file),
        /className="player-add-error"[^>]*role="status"/,
        `${file} 的错误文案不应自带 role=status`,
      )
    }
  })

  it('播放器仍负责播报字幕、弹幕、续看与来源切换结果', () => {
    const player = read('src/pages/PlayerPage.jsx')
    const resume = read('src/utils/playbackResume.js')
    assert.ok(countCalls(player) >= 10)
    assert.match(player, /announceStatus\(text\)/)
    assert.match(player, /buildResumeNotice/)
    assert.match(resume, /继续播放/)
    for (const text of ['已添加字幕地址', '弹幕', '已切换到来源']) {
      assert.ok(player.includes(text), `播放器缺少「${text}」相关反馈`)
    }
  })
})

/** 首页是 keyed 路由；离开即卸载，跨页提示只能放进导航 state。 */
describe('跨页中文提示守护', () => {
  it('续看信息过期时把提示交给详情页，而不是写在即将卸载的首页', () => {
    const home = read('src/pages/HomePage.jsx')
    const detail = read('src/pages/DetailPage.jsx')
    assert.match(home, /state: \{ notice: '这一集的播放信息已过期/)
    assert.match(detail, /passed\.notice/)
    assert.doesNotMatch(home.slice(home.indexOf('function handleContinue')), /setLocalNotice\('这一集的播放信息已过期/)
  })
})

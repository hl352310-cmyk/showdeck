import { describe, it, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'

const originalWindow = globalThis.window
const originalWarn = console.warn
const CHINESE = /[\u4e00-\u9fff]/
let map
let caseNo = 0

/** 每个用例载入独立的 settingsService 实例，避开模块内的本会话引导标记。 */
function freshService() {
  caseNo += 1
  return import(`../src/services/settingsService.js?case=${caseNo}`)
}

function installStorage(seed = {}, overrides = {}) {
  map = new Map(Object.entries(seed))
  globalThis.window = {
    localStorage: {
      getItem: (key) => (map.has(key) ? map.get(key) : null),
      setItem: (key, value) => { map.set(key, String(value)) },
      removeItem: (key) => { map.delete(key) },
      ...overrides,
    },
  }
}

beforeEach(() => {
  console.warn = () => {}
})

afterEach(() => {
  console.warn = originalWarn
  if (originalWindow === undefined) {
    delete globalThis.window
  } else {
    globalThis.window = originalWindow
  }
})

describe('设置归一化', () => {
  it('首次使用返回完整默认对象', async () => {
    installStorage()
    const { getSettings } = await freshService()
    assert.deepEqual(getSettings(), {
      rememberProgress: true,
      showDisclaimer: true,
      onboardingCompleted: false,
      theme: 'dark',
      metadata: { token: '' },
    })
  })

  it('老数据缺字段、类型错误时逐项回退默认值', async () => {
    installStorage({ 'drama_hub:settings': JSON.stringify({
      rememberProgress: 'true',
      showDisclaimer: 0,
      onboardingCompleted: null,
      theme: 'auto',
      metadata: { token: 42 },
    }) })
    const { getSettings } = await freshService()
    assert.deepEqual(getSettings(), {
      rememberProgress: true,
      showDisclaimer: true,
      onboardingCompleted: false,
      theme: 'dark',
      metadata: { token: '' },
    })
  })

  it('数组与字符串形态的脏设置不会带崩页面', async () => {
    installStorage({ 'drama_hub:settings': '[]' })
    const first = await freshService()
    assert.equal(first.getSettings().theme, 'dark')
    installStorage({ 'drama_hub:settings': '"oops"' })
    const second = await freshService()
    assert.equal(second.isRememberProgress(), true)
  })

  it('局部更新保留其他字段，并把合法主题与开关写入本地', async () => {
    installStorage()
    const { updateSettings, getSettings } = await freshService()
    const next = updateSettings({ theme: 'light', rememberProgress: false })
    assert.equal(next.theme, 'light')
    assert.equal(next.rememberProgress, false)
    assert.equal(next.showDisclaimer, true)
    assert.equal(getSettings().theme, 'light')
    assert.deepEqual(JSON.parse(map.get('drama_hub:settings')).metadata, { token: '' })
  })

  it('非法 patch 被忽略；写盘失败抛中文错误', async () => {
    installStorage()
    const service = await freshService()
    assert.deepEqual(service.updateSettings(null), service.getSettings())
    assert.deepEqual(service.updateSettings(['x']), service.getSettings())

    installStorage({}, { setItem: () => { throw new Error('denied') } })
    const failing = await freshService()
    assert.throws(() => failing.updateSettings({ theme: 'light' }), CHINESE)
  })
})

describe('首次启动引导判断', () => {
  it('全新用户显示引导；已有规则或设置文件时不再打扰', async () => {
    installStorage()
    const fresh = await freshService()
    assert.equal(fresh.shouldShowOnboarding(), true)

    installStorage({ 'drama_hub:rules': JSON.stringify([{ id: 'r1' }]) })
    const withRules = await freshService()
    assert.equal(withRules.shouldShowOnboarding(), false)

    installStorage({ 'drama_hub:settings': JSON.stringify({ rememberProgress: true }) })
    const upgraded = await freshService()
    assert.equal(upgraded.shouldShowOnboarding(), false)
  })

  it('空数组与损坏数据不算老用户数据', async () => {
    installStorage({ 'drama_hub:rules': '[]', 'drama_hub:progress': '{bad' })
    const service = await freshService()
    assert.equal(service.shouldShowOnboarding(), true)
  })

  it('设置键被旧版本写坏成数组或字符串时不再重复引导', async () => {
    for (const broken of ['[]', '"oops"', '42', 'false']) {
      installStorage({ 'drama_hub:settings': broken })
      const service = await freshService()
      assert.equal(service.shouldShowOnboarding(), false)
      assert.equal(service.getSettings().theme, 'dark')
    }
  })

  it('设置键内容损坏被清理后仍按老用户处理', async () => {
    installStorage({ 'drama_hub:settings': '{not json' })
    // 存储层会清掉坏键并按 fallback 返回 null，此时仍视为全新用户。
    const service = await freshService()
    assert.equal(service.shouldShowOnboarding(), true)
    assert.equal(map.has('drama_hub:settings'), false)
  })

  it('完成引导后本会话不再重复弹出', async () => {
    installStorage()
    const service = await freshService()
    assert.equal(service.shouldShowOnboarding(), true)
    service.completeOnboarding()
    assert.equal(service.shouldShowOnboarding(), false)
    assert.equal(JSON.parse(map.get('drama_hub:settings')).onboardingCompleted, true)
  })
})

describe('可选元数据 Token', () => {
  it('读取时自动去空白；老数据没有 metadata 字段时安静降级', async () => {
    installStorage({ 'drama_hub:settings': JSON.stringify({ theme: 'light' }) })
    const service = await freshService()
    assert.equal(service.getMetadataToken(), '')
    assert.equal(service.hasMetadataToken(), false)
  })

  it('保存与清除只改 Token，不覆盖主题等设置', async () => {
    installStorage({ 'drama_hub:settings': JSON.stringify({ theme: 'light', rememberProgress: false }) })
    const service = await freshService()
    service.setMetadataToken('  my-token  ')
    assert.equal(service.getMetadataToken(), 'my-token')
    assert.equal(service.hasMetadataToken(), true)
    assert.equal(service.getSettings().theme, 'light')
    assert.equal(service.getSettings().rememberProgress, false)

    service.clearMetadataToken()
    assert.equal(service.getMetadataToken(), '')
    assert.equal(service.hasMetadataToken(), false)
  })

  it('超长 / 非字符串 Token 给出中文提示或按空串处理', async () => {
    installStorage()
    const service = await freshService()
    assert.throws(() => service.setMetadataToken('x'.repeat(513)), CHINESE)
    service.setMetadataToken(null)
    assert.equal(service.getMetadataToken(), '')
  })
})

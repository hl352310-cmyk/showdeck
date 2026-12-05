import { describe, it, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildUpdateNoticeBody,
  isSupported,
  getPermission,
  describePermission,
  requestPermission,
  notifyOnAppOpen,
} from '../src/services/notificationService.js'

const originalWindow = globalThis.window
const originalWarn = console.warn
const CHINESE = /[\u4e00-\u9fff]/
const FRIDAY = new Date(2026, 11, 4, 12, 0, 0) // 2026-12-04 星期五
const SATURDAY = new Date(2026, 11, 5, 12, 0, 0)

let map
let created
let focusCount
let requestCount
let constructorError

class MockNotification {
  constructor(title, options) {
    if (constructorError) {
      throw constructorError
    }
    this.title = title
    this.options = options
    this.listeners = {}
    created.push(this)
  }

  addEventListener(type, handler) {
    this.listeners[type] = handler
  }

  static async requestPermission() {
    requestCount += 1
    return MockNotification.permissionValue === 'prompt' ? 'prompt' : MockNotification.permissionValue
  }
}

/** 安装一套最小浏览器环境；permission 决定模拟的授权状态。 */
function installEnvironment(entries = [], permission = 'granted', storageOverrides = {}) {
  map = new Map()
  map.set('drama_hub:calendar', JSON.stringify(entries))
  created = []
  focusCount = 0
  requestCount = 0
  constructorError = null
  MockNotification.permission = permission
  MockNotification.permissionValue = permission
  MockNotification.requestPermission = async () => {
    requestCount += 1
    return MockNotification.permissionValue === 'prompt' ? 'prompt' : MockNotification.permissionValue
  }
  globalThis.window = {
    localStorage: {
      getItem: (key) => (map.has(key) ? map.get(key) : null),
      setItem: (key, value) => { map.set(key, String(value)) },
      removeItem: (key) => { map.delete(key) },
      ...storageOverrides,
    },
    Notification: MockNotification,
    focus: () => { focusCount += 1 },
  }
}

function entry(id, weekday, time, title, note = '') {
  return {
    id,
    title,
    weekday,
    time,
    note,
    dramaId: '',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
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

describe('通知能力与授权状态', () => {
  it('没有浏览器环境时按不支持处理，中文说明不误报', () => {
    delete globalThis.window
    assert.equal(isSupported(), false)
    assert.equal(getPermission(), 'unsupported')
    assert.match(describePermission(), CHINESE)
  })

  it('prompt 与未知状态归一到 default，不再误报成「浏览器不支持」', () => {
    for (const permission of ['prompt', 'weird', 42]) {
      installEnvironment([], permission)
      assert.equal(getPermission(), 'default')
      assert.match(describePermission(), /未设置/)
    }
    installEnvironment([], 'granted')
    assert.equal(getPermission(), 'granted')
    assert.match(describePermission(), /已开启/)
    installEnvironment([], 'denied')
    assert.equal(getPermission(), 'denied')
    assert.match(describePermission(), /已拒绝/)
  })

  it('读取权限抛异常时静默降级，不影响页面', () => {
    installEnvironment()
    Object.defineProperty(MockNotification, 'permission', {
      get() { throw new Error('blocked') },
      configurable: true,
    })
    assert.equal(getPermission(), 'unsupported')
    delete MockNotification.permission
    MockNotification.permission = 'granted'
  })
})

describe('本地通知授权流程', () => {
  it('不支持时给出中文拒绝，不调用浏览器授权', async () => {
    delete globalThis.window
    await assert.rejects(() => requestPermission(), CHINESE)
  })

  it('已授权直接返回；已拒绝不再骚扰用户', async () => {
    installEnvironment([], 'granted')
    assert.equal(await requestPermission(), 'granted')
    assert.equal(requestCount, 0)
    installEnvironment([], 'denied')
    await assert.rejects(() => requestPermission(), CHINESE)
    assert.equal(requestCount, 0)
  })

  it('用户未允许或浏览器抛错时都给出中文提示', async () => {
    installEnvironment([], 'default')
    await assert.rejects(() => requestPermission(), CHINESE)
    assert.equal(requestCount, 1)

    MockNotification.requestPermission = async () => { throw new Error('blocked') }
    await assert.rejects(() => requestPermission(), CHINESE)
  })

  it('用户允许后返回授权状态', async () => {
    installEnvironment([], 'default')
    MockNotification.permissionValue = 'granted'
    assert.equal(await requestPermission(), 'granted')
  })
})

describe('当天更新提醒', () => {
  it('未授权或当天没有更新时不发送通知', () => {
    installEnvironment([entry('c1', 5, '20:00', '测试剧')], 'denied')
    assert.equal(notifyOnAppOpen(FRIDAY), false)
    assert.equal(created.length, 0)

    installEnvironment([entry('c1', 1, '20:00', '周一剧')])
    assert.equal(notifyOnAppOpen(FRIDAY), false)
    assert.equal(created.length, 0)
  })

  it('发送一条中文通知，点击后回到应用窗口', () => {
    installEnvironment([entry('c1', 5, '20:00', '测试剧', '第二季上线')])
    assert.equal(notifyOnAppOpen(FRIDAY), true)
    assert.equal(created.length, 1)
    assert.equal(created[0].title, '剧集更新提醒')
    assert.match(created[0].options.body, /测试剧（20:00） — 第二季上线/)
    assert.equal(created[0].options.tag, 'drama-hub-daily-update')
    created[0].listeners.click()
    assert.equal(focusCount, 1)
    assert.equal(JSON.parse(map.get('drama_hub:notification')).lastShownDate, '2026-12-04')
  })

  it('同一天只提醒一次，换一天可以再次提醒', () => {
    installEnvironment([
      entry('c1', 5, '20:00', '周五剧'),
      entry('c2', 6, '', '周六剧', '时间待定'),
    ])
    assert.equal(notifyOnAppOpen(FRIDAY), true)
    assert.equal(notifyOnAppOpen(FRIDAY), false)
    assert.equal(created.length, 1)
    assert.equal(notifyOnAppOpen(SATURDAY), true)
    assert.equal(created.length, 2)
    assert.match(created[1].options.body, /周六剧（时间待定）/)
  })

  it('超过三条时收拢剩余数量，提示去日程查看', () => {
    installEnvironment([
      entry('c1', 5, '20:00', '剧一'),
      entry('c2', 5, '21:00', '剧二'),
      entry('c3', 5, '22:00', '剧三'),
      entry('c4', 5, '23:00', '剧四'),
    ])
    assert.equal(notifyOnAppOpen(FRIDAY), true)
    assert.match(created[0].options.body, /另有 1 条，打开「日程」查看/)
  })

  it('通知无法弹出时不写去重标记，下次还能重试', () => {
    installEnvironment([entry('c1', 5, '20:00', '测试剧')])
    constructorError = new Error('blocked')
    assert.equal(notifyOnAppOpen(FRIDAY), false)
    assert.equal(map.has('drama_hub:notification'), false)
  })

  it('本地存储写失败时不影响本次通知', () => {
    installEnvironment([entry('c1', 5, '20:00', '测试剧')], 'granted', {
      setItem: () => { throw new Error('denied') },
    })
    assert.equal(notifyOnAppOpen(FRIDAY), true)
    assert.equal(created.length, 1)
  })
})

describe('通知正文体检', () => {
  it('最多列三条，其余汇总成中文提示', () => {
    const body = buildUpdateNoticeBody([
      entry('c1', 1, '20:00', '剧一'),
      entry('c2', 2, '21:00', '剧二'),
      entry('c3', 3, '', '剧三'),
      entry('c4', 4, '22:00', '剧四'),
      entry('c5', 5, '23:00', '剧五'),
    ])
    assert.match(body, /剧一（20:00）/)
    assert.match(body, /剧三（时间待定）/)
    assert.doesNotMatch(body, /剧四/)
    assert.match(body, /另有 2 条，打开「日程」查看/)
  })

  it('超长剧名与备注被截断，坏条目安全降级', () => {
    const body = buildUpdateNoticeBody([
      { title: '长'.repeat(80), time: '20:00', note: '备'.repeat(200) },
      null,
      { title: '', time: '', note: '   ' },
    ])
    assert.match(body, /…/)
    assert.equal(body.length < 200, true)
    assert.match(body, /未命名剧集（时间待定）/)
  })

  it('空列表不产生正文', () => {
    assert.equal(buildUpdateNoticeBody([]), '')
    assert.equal(buildUpdateNoticeBody(null), '')
  })
})

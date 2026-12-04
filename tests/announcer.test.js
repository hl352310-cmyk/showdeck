import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { announceError, announceStatus, clearAnnouncements } from '../src/utils/announcer.js'

const originalWindow = globalThis.window
const originalDocument = globalThis.document

/** 恢复全局对象，避免测试之间互相污染。 */
function restoreGlobals() {
  if (originalWindow === undefined) {
    delete globalThis.window
  } else {
    globalThis.window = originalWindow
  }
  if (originalDocument === undefined) {
    delete globalThis.document
  } else {
    globalThis.document = originalDocument
  }
}

/** 构造假的 live region 节点与 window/document，不依赖 jsdom。 */
function installEnv({ hidden = false, raf = false } = {}) {
  const createNode = (id) => ({ id, textContent: '', isConnected: true })
  const nodes = {
    'app-live-polite': createNode('app-live-polite'),
    'app-live-assertive': createNode('app-live-assertive'),
  }
  const rafQueue = []
  globalThis.document = {
    visibilityState: hidden ? 'hidden' : 'visible',
    getElementById: (id) => nodes[id] || null,
  }
  globalThis.window = {}
  if (raf) {
    globalThis.window.requestAnimationFrame = (callback) => {
      rafQueue.push(callback)
      return rafQueue.length
    }
  }
  return { nodes, rafQueue }
}

/** 按入队顺序执行所有 rAF 回调。 */
function flushRaf(rafQueue) {
  const pending = rafQueue.splice(0, rafQueue.length)
  pending.forEach((callback) => callback())
}

/** 等待 0ms 定时器回调执行完毕。 */
function nextTick() {
  return new Promise((resolve) => setTimeout(resolve, 20))
}

describe('无障碍播报器', () => {
  it('后台且无 rAF 时通过 0ms 定时器写入中文', async () => {
    try {
      const { nodes } = installEnv({ hidden: true, raf: false })
      announceStatus('后台也能播报')
      assert.equal(nodes['app-live-polite'].textContent, '')
      await nextTick()
      assert.equal(nodes['app-live-polite'].textContent, '后台也能播报')
    } finally {
      restoreGlobals()
    }
  })

  it('后台即使有 rAF 也改用定时器兜底', async () => {
    try {
      const { nodes, rafQueue } = installEnv({ hidden: true, raf: true })
      announceError('后台错误播报')
      assert.equal(rafQueue.length, 0)
      await nextTick()
      assert.equal(nodes['app-live-assertive'].textContent, '后台错误播报')
    } finally {
      restoreGlobals()
    }
  })

  it('连续两次播报最终只保留新文案', () => {
    try {
      const { nodes, rafQueue } = installEnv({ raf: true })
      announceStatus('旧文案')
      announceStatus('新文案')
      flushRaf(rafQueue)
      assert.equal(nodes['app-live-polite'].textContent, '新文案')
    } finally {
      restoreGlobals()
    }
  })

  it('定时器路径下连续两次播报也只有新文案生效', async () => {
    try {
      const { nodes } = installEnv({ hidden: true, raf: false })
      announceStatus('第一条')
      announceStatus('第二条')
      await nextTick()
      assert.equal(nodes['app-live-polite'].textContent, '第二条')
    } finally {
      restoreGlobals()
    }
  })

  it('clearAnnouncements 取消所有待写入回调', () => {
    try {
      const { nodes, rafQueue } = installEnv({ raf: true })
      announceStatus('待播报')
      announceError('待播报错误')
      clearAnnouncements()
      flushRaf(rafQueue)
      assert.equal(nodes['app-live-polite'].textContent, '')
      assert.equal(nodes['app-live-assertive'].textContent, '')
    } finally {
      restoreGlobals()
    }
  })

  it('节点已断开连接时放弃写入', () => {
    try {
      const { nodes, rafQueue } = installEnv({ raf: true })
      nodes['app-live-polite'].isConnected = false
      announceStatus('断开后不写入')
      flushRaf(rafQueue)
      assert.equal(nodes['app-live-polite'].textContent, '')
    } finally {
      restoreGlobals()
    }
  })

  it('window 或 document 不存在时不抛错', () => {
    try {
      delete globalThis.window
      delete globalThis.document
      assert.doesNotThrow(() => announceStatus('无环境'))
      assert.doesNotThrow(() => announceError('无环境'))
      assert.doesNotThrow(() => clearAnnouncements())
    } finally {
      restoreGlobals()
    }
  })
})

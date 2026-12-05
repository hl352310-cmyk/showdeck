import { describe, it, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'

const originalWindow = globalThis.window
const originalWarn = console.warn
const URL_A = 'https://example.com/repo-a/index.json'
const URL_B = 'https://example.com/repo-b/index.json'
let map
let caseNo = 0

/** 每个用例载入独立的服务实例，避免模块内队列状态互相干扰。 */
function freshService() {
  caseNo += 1
  return import(`../src/services/repoService.js?case=${caseNo}`)
}

function seedRepos(repos) {
  map = new Map([['drama_hub:repos', JSON.stringify(repos)]])
  globalThis.window = {
    localStorage: {
      getItem: (key) => (map.has(key) ? map.get(key) : null),
      setItem: (key, value) => { map.set(key, String(value)) },
      removeItem: (key) => { map.delete(key) },
    },
  }
}

beforeEach(() => { console.warn = () => {} })

afterEach(() => {
  console.warn = originalWarn
  if (originalWindow === undefined) {
    delete globalThis.window
  } else {
    globalThis.window = originalWindow
  }
})

describe('规则仓库订阅去重', () => {
  it('同一地址重复存储时只保留第一条', async () => {
    seedRepos([
      { url: URL_A, name: '先订阅的', version: '1' },
      { url: URL_B, name: '另一个仓库', version: '1' },
      { url: URL_A, name: '重复副本', version: '2' },
    ])
    const { listRepos } = await freshService()
    const repos = listRepos()
    assert.deepEqual(repos.map((item) => item.name), ['先订阅的', '另一个仓库'])
  })

  it('去重后重复地址仍被识别为已订阅', async () => {
    seedRepos([
      { url: URL_A, name: '先订阅的', version: '1' },
      { url: URL_A, name: '重复副本', version: '1' },
    ])
    const { listRepos, subscribe } = await freshService()
    assert.equal(listRepos().length, 1)
    assert.throws(
      () => subscribe({ url: URL_A, name: '新内容', version: '2', rules: [] }),
      /已经订阅过/,
    )
  })

  it('非法地址与空条目不影响正常订阅', async () => {
    seedRepos([null, { url: 'http://127.0.0.1/secret' }, { url: URL_A, name: '正常', version: '1' }])
    const { listRepos } = await freshService()
    assert.deepEqual(listRepos().map((item) => item.name), ['正常'])
  })
})

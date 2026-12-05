import { describe, it, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_PLAYER_PREFERENCES,
  PLAYER_SPEEDS,
  normalizePlayerPreferences,
  readPlayerPreferences,
  savePlayerPreferences,
} from '../src/utils/playerPreferences.js'

const originalWindow = globalThis.window
let map

function installStorage(overrides = {}) {
  map = new Map()
  globalThis.window = {
    localStorage: {
      getItem: (key) => (map.has(key) ? map.get(key) : null),
      setItem: (key, value) => { map.set(key, String(value)) },
      removeItem: (key) => { map.delete(key) },
      ...overrides,
    },
  }
}

afterEach(() => {
  if (originalWindow === undefined) {
    delete globalThis.window
  } else {
    globalThis.window = originalWindow
  }
})

describe('播放器偏好归一化', () => {
  it('合法值原样保留', () => {
    assert.deepEqual(normalizePlayerPreferences({ volume: 0.4, muted: true, speedIndex: 3 }), {
      volume: 0.4,
      muted: true,
      speedIndex: 3,
    })
  })

  it('坏数据与越界值回退默认，不抛异常', () => {
    for (const raw of [null, undefined, [], 'oops', 42]) {
      assert.deepEqual(normalizePlayerPreferences(raw), DEFAULT_PLAYER_PREFERENCES)
    }
    assert.deepEqual(normalizePlayerPreferences({ volume: 9, muted: 'false', speedIndex: 99 }), {
      volume: 1,
      muted: false,
      speedIndex: 1,
    })
    assert.deepEqual(normalizePlayerPreferences({ volume: NaN, speedIndex: -2 }), {
      volume: 0,
      muted: false,
      speedIndex: 1,
    })
    assert.equal(PLAYER_SPEEDS.length, 5)
  })
})

describe('播放器偏好本地读写', () => {
  beforeEach(() => installStorage())

  it('保存后读回同一套音量 / 静音 / 倍速', () => {
    assert.equal(savePlayerPreferences({ volume: 0.3, muted: true, speedIndex: 4 }), true)
    assert.deepEqual(readPlayerPreferences(), { volume: 0.3, muted: true, speedIndex: 4 })
  })

  it('没有保存过时返回默认值', () => {
    assert.deepEqual(readPlayerPreferences(), DEFAULT_PLAYER_PREFERENCES)
  })

  it('本地内容损坏时回退默认并清掉坏键', () => {
    map.set('drama_hub:player-preferences', '{bad json')
    assert.deepEqual(readPlayerPreferences(), DEFAULT_PLAYER_PREFERENCES)
    assert.equal(map.has('drama_hub:player-preferences'), false)
  })

  it('存储不可用时安静降级，不影响播放', () => {
    installStorage({ setItem: () => { throw new Error('quota') } })
    assert.equal(savePlayerPreferences({ volume: 0.5, muted: false, speedIndex: 2 }), false)
  })
})

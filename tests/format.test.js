import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { formatTime, formatEpisodeLabel, formatPercent, dedupeMeta } from '../src/utils/format.js'

describe('formatTime', () => {
  it('0、负数与非法值格式化为 00:00', () => {
    assert.equal(formatTime(0), '00:00')
    assert.equal(formatTime(-12), '00:00')
    assert.equal(formatTime(NaN), '00:00')
    assert.equal(formatTime(Infinity), '00:00')
    assert.equal(formatTime('60'), '00:00')
  })

  it('小数秒向下取整并补齐两位', () => {
    assert.equal(formatTime(1), '00:01')
    assert.equal(formatTime(1.9), '00:01')
    assert.equal(formatTime(59.99), '00:59')
    assert.equal(formatTime(65.9), '01:05')
    assert.equal(formatTime(3599), '59:59')
  })

  it('超过一小时使用 h:mm:ss', () => {
    assert.equal(formatTime(3600), '1:00:00')
    assert.equal(formatTime(3661), '1:01:01')
    assert.equal(formatTime(7322.8), '2:02:02')
  })
})

describe('formatEpisodeLabel', () => {
  it('数字与数字字符串均生成 S/E 标签', () => {
    assert.equal(formatEpisodeLabel(1, 3), 'S1E3')
    assert.equal(formatEpisodeLabel('2', '10'), 'S2E10')
  })

  it('小数取整、非法值与非正数归零', () => {
    assert.equal(formatEpisodeLabel(2.9, 3.9), 'S2E3')
    assert.equal(formatEpisodeLabel('abc', 5), 'S0E5')
    assert.equal(formatEpisodeLabel(-1, -2), 'S0E0')
    assert.equal(formatEpisodeLabel(null, undefined), 'S0E0')
  })

  it('无穷大等脏数据不拼进标签', () => {
    assert.equal(formatEpisodeLabel(Infinity, 3), 'S0E3')
    assert.equal(formatEpisodeLabel(1, -Infinity), 'S1E0')
    assert.equal(formatEpisodeLabel(NaN, NaN), 'S0E0')
  })
})

describe('formatPercent', () => {
  it('四舍五入到整数', () => {
    assert.equal(formatPercent(0), 0)
    assert.equal(formatPercent(49.4), 49)
    assert.equal(formatPercent(49.5), 50)
    assert.equal(formatPercent('42'), 42)
  })

  it('越界值钳制到 0–100', () => {
    assert.equal(formatPercent(-1), 0)
    assert.equal(formatPercent(-999), 0)
    assert.equal(formatPercent(100.4), 100)
    assert.equal(formatPercent(999), 100)
  })

  it('非法值回退为 0', () => {
    assert.equal(formatPercent(NaN), 0)
    assert.equal(formatPercent(undefined), 0)
    assert.equal(formatPercent('abc'), 0)
    assert.equal(formatPercent(Infinity), 0)
  })
})

describe('dedupeMeta', () => {
  it('过滤空值与非字符串，按首次出现顺序去重', () => {
    assert.deepEqual(
      dedupeMeta(['2021 年', '美国', '美国', '', '   ', null, undefined, 42, '原版', '2021 年']),
      ['2021 年', '美国', '原版'],
    )
  })

  it('首尾空白先裁剪再去重，卡片不会出现两个相同标签', () => {
    assert.deepEqual(
      dedupeMeta([' 2021 年 ', '美国', ' 美国  ', '\t原版\n', '原版']),
      ['2021 年', '美国', '原版'],
    )
  })

  it('保留首次出现顺序', () => {
    assert.deepEqual(dedupeMeta(['原版', '美国', '原版']), ['原版', '美国'])
  })

  it('非法输入返回空数组', () => {
    assert.deepEqual(dedupeMeta(null), [])
    assert.deepEqual(dedupeMeta(undefined), [])
    assert.deepEqual(dedupeMeta('字符串'), [])
    assert.deepEqual(dedupeMeta(42), [])
    assert.deepEqual(dedupeMeta([]), [])
  })
})

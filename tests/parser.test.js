import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { ParserError, resolveUrl, parseSearch, parseDetail, parsePlay } from '../server/parser.js'

const BASE_URL = 'https://example.com/search/?q=demo'

const SEARCH_HTML = `
  <ul class="result">
    <li class="item"><h3><a href="/detail/1.html">示例剧集 2021</a></h3><span class="year">2021</span></li>
    <li class="item"><h3><a href="https://example.com/detail/2.html">另一部剧</a></h3><span class="year">2022 年</span></li>
    <li class="item"><h3><a href="/detail/1.html">重复链接不应出现</a></h3><span class="year">2023</span></li>
    <li class="item"><h3><span>没有详情链接</span></h3><span class="year">2024</span></li>
  </ul>
`

const MULTI_SEASON_HTML = `
  <div class="season">
    <h2>第一季</h2>
    <ul>
      <li class="ep"><a href="/play/1-1.html">第1集</a></li>
      <li class="ep"><a href="/play/1-2.html">第2集</a></li>
    </ul>
  </div>
  <div class="season">
    <h2>第二季</h2>
    <ul><li class="ep"><a href="/play/2-1.html">第二季第1集</a></li></ul>
  </div>
`

const FLAT_SEASON_HTML = `
  <ul class="flat">
    <li class="ep"><a href="/play/flat-1.html">单季第1集</a></li>
    <li class="ep"><a href="/play/flat-2.html">单季第2集</a></li>
  </ul>
`

const SEARCH_SELECTORS = {
  list: '.result .item',
  title: 'h3',
  link: 'a@href',
  year: '.year',
}

const DETAIL_SELECTORS = {
  seasons: '.season',
  seasonTitle: 'h2',
  episodes: '.ep',
  episodeTitle: 'a',
  episodeLink: 'a@href',
}

describe('resolveUrl', () => {
  it('把相对链接按当前页面补全为绝对地址', () => {
    assert.equal(resolveUrl('/detail/1.html', BASE_URL), 'https://example.com/detail/1.html')
    assert.equal(resolveUrl('../detail/2.html', 'https://example.com/list/index.html'), 'https://example.com/detail/2.html')
    assert.equal(resolveUrl('//cdn.example.org/v.mp4', BASE_URL), 'https://cdn.example.org/v.mp4')
    assert.equal(resolveUrl('https://example.org/v.mp4', BASE_URL), 'https://example.org/v.mp4')
  })

  it('data:video 仅在 allowData 为真时放行', () => {
    const dataUrl = 'data:video/mp4;base64,AAAA'
    assert.equal(resolveUrl(dataUrl, BASE_URL), '')
    assert.equal(resolveUrl(dataUrl, BASE_URL, false), '')
    assert.equal(resolveUrl(dataUrl, BASE_URL, true), dataUrl)
    assert.equal(resolveUrl('data:text/html,<b>x</b>', BASE_URL, true), '')
  })

  it('危险协议与空值返回空串', () => {
    assert.equal(resolveUrl('javascript:alert(1)', BASE_URL, true), '')
    assert.equal(resolveUrl('ftp://example.com/v.mp4', BASE_URL), '')
    assert.equal(resolveUrl('file:///etc/passwd', BASE_URL), '')
    assert.equal(resolveUrl('   ', BASE_URL), '')
    assert.equal(resolveUrl(null, BASE_URL), '')
  })
})

describe('parseSearch', () => {
  it('补全相对详情链接、提取年份并去重', () => {
    const results = parseSearch(SEARCH_HTML, {
      id: 'rule-1',
      name: '示例规则',
      selectors: { search: SEARCH_SELECTORS },
    }, BASE_URL)

    assert.equal(results.length, 2)
    assert.equal(results[0].title, '示例剧集 2021')
    assert.equal(results[0].detailUrl, 'https://example.com/detail/1.html')
    assert.equal(results[0].year, 2021)
    assert.equal(results[1].title, '另一部剧')
    assert.equal(results[1].detailUrl, 'https://example.com/detail/2.html')
    assert.equal(results[1].year, 2022)
    assert.equal(results[0].ruleId, 'rule-1')
    assert.equal(results[0].sourceName, '示例规则')
    assert.deepEqual(results[0].seasons, [])
    assert.ok(results[0].id.startsWith('d_'))
    assert.notEqual(results[0].id, results[1].id)
  })

  it('空页面抛中文 ParserError', () => {
    assert.throws(
      () => parseSearch('  ', { selectors: { search: SEARCH_SELECTORS } }, BASE_URL),
      (error) => error instanceof ParserError && error.message.includes('页面内容为空'),
    )
  })
})

describe('parseDetail', () => {
  it('多季结构按季分组并补全分集链接', () => {
    const seasons = parseDetail(MULTI_SEASON_HTML, {
      selectors: { detail: DETAIL_SELECTORS },
    }, BASE_URL)

    assert.equal(seasons.length, 2)
    assert.deepEqual(seasons.map((season) => season.index), [1, 2])
    assert.deepEqual(seasons.map((season) => season.title), ['第一季', '第二季'])
    assert.equal(seasons[0].episodes.length, 2)
    assert.equal(seasons[0].episodes[0].title, '第1集')
    assert.equal(seasons[0].episodes[0].detailUrl, 'https://example.com/play/1-1.html')
    assert.equal(seasons[0].episodes[1].detailUrl, 'https://example.com/play/1-2.html')
    assert.equal(seasons[1].episodes.length, 1)
    assert.equal(seasons[1].episodes[0].detailUrl, 'https://example.com/play/2-1.html')
  })

  it('找不到季节点时降级为单季平面列表', () => {
    const seasons = parseDetail(FLAT_SEASON_HTML, {
      selectors: { detail: DETAIL_SELECTORS },
    }, BASE_URL)

    assert.equal(seasons.length, 1)
    assert.equal(seasons[0].index, 1)
    assert.equal(seasons[0].title, '第 1 季')
    assert.deepEqual(seasons[0].episodes.map((episode) => episode.title), ['单季第1集', '单季第2集'])
    assert.deepEqual(seasons[0].episodes.map((episode) => episode.index), [1, 2])
    assert.equal(seasons[0].episodes[0].detailUrl, 'https://example.com/play/flat-1.html')
  })

  it('没有任何分集或页面为空时抛中文 ParserError', () => {
    const rule = { selectors: { detail: DETAIL_SELECTORS } }
    assert.throws(
      () => parseDetail('<div class="season"><h2>第一季</h2></div>', rule, BASE_URL),
      (error) => error instanceof ParserError && error.message.includes('没有解析到任何分集'),
    )
    assert.throws(
      () => parseDetail('', rule, BASE_URL),
      (error) => error instanceof ParserError && error.message.includes('页面内容为空'),
    )
  })
})

describe('parsePlay', () => {
  it('通过 @src 读取视频直链并补全相对地址', () => {
    const html = '<div class="player"><video id="v" src="/video/episode-01.mp4"></video></div>'
    const url = parsePlay(html, { selectors: { play: { videoSrc: 'video@src' } } }, BASE_URL)
    assert.equal(url, 'https://example.com/video/episode-01.mp4')
  })

  it('允许 data:video 直链', () => {
    const html = '<video src="data:video/mp4;base64,AAAA"></video>'
    assert.equal(
      parsePlay(html, { selectors: { play: { videoSrc: 'video@src' } } }, BASE_URL),
      'data:video/mp4;base64,AAAA',
    )
  })

  it('找不到播放地址或页面为空时抛中文 ParserError', () => {
    const rule = { selectors: { play: { videoSrc: 'video@src' } } }
    assert.throws(
      () => parsePlay('<div class="player"></div>', rule, BASE_URL),
      (error) => error instanceof ParserError && error.message.includes('没有找到可播放的视频地址'),
    )
    assert.throws(
      () => parsePlay('   ', rule, BASE_URL),
      (error) => error instanceof ParserError && error.message.includes('页面内容为空'),
    )
  })
})

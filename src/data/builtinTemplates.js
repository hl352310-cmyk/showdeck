/**
 * 内置规则模板包（M4）。
 *
 * 合规约束：这里只有「如何从网页结构中提取信息」的通用选择器配置。
 * 不含影视内容、不含真实站点域名/名称/品牌、不指向或推广任何站点，
 * 字段语义一律是通用的网页结构提取。siteUrl 一律使用 IANA 保留的占位域名。
 *
 * 这份数据是只读静态数据，随应用一起打包；模板本身不写入 localStorage，
 * 只有用户主动「启用」时才由 builtinTemplateService 复制成一条普通规则。
 */

// 占位示例域名，不是任何真实站点
export const PLACEHOLDER_SITE_URL = 'https://example.com'

/**
 * 每条模板沿用现有 Rule 结构：id / name / siteUrl / enabled / selectors / createdAt。
 * description 与 fieldNotes 只用于界面展示，启用时会被剔除，不会写进用户规则。
 */
export const BUILTIN_TEMPLATES = [
  {
    id: 'builtin_template_search',
    name: '通用搜索模板',
    description: '从搜索结果页提取剧名、链接与封面，适合照着改造搜索选择器。',
    siteUrl: PLACEHOLDER_SITE_URL,
    enabled: false,
    selectors: {
      search: {
        urlTemplate: '{site}/search?q={keyword}',
        list: '.result-item',
        title: 'h3 a',
        link: 'h3 a@href',
        cover: 'img@src',
        year: '.meta .year',
        region: '.meta .region',
        version: '.meta .version',
      },
      detail: {
        seasons: '.season-tab',
        seasonTitle: 'text',
        episodes: '.episode-item',
        episodeTitle: 'a@text',
        episodeLink: 'a@href',
      },
      play: {
        videoSrc: 'video@src',
      },
    },
    fieldNotes: {
      search: 'urlTemplate 用 {site} 与 {keyword} 拼出搜索地址；list / title / link 决定结果列表与跳转链接。',
      detail: 'seasons 对应季切换入口；episodes、episodeTitle、episodeLink 描述分集列表。',
      play: 'videoSrc 描述播放页中可播放地址所在的标签与属性。',
    },
    createdAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'builtin_template_detail',
    name: '通用详情模板',
    description: '按「剧 → 季 → 集」组织页面的结构模板，适合照着改造详情选择器。',
    siteUrl: PLACEHOLDER_SITE_URL,
    enabled: false,
    selectors: {
      search: {
        urlTemplate: '{site}/find?word={keyword}',
        list: '.card-list .card',
        title: 'a.title',
        link: 'a.title@href',
        cover: 'img.cover@src',
        year: '.info .year',
        region: '.info .region',
        version: '.info .version',
      },
      detail: {
        seasons: '.season-list > li',
        seasonTitle: 'a@text',
        episodes: '.episodes .episode',
        episodeTitle: '.episode a@text',
        episodeLink: '.episode a@href',
      },
      play: {
        videoSrc: 'video source@src',
      },
    },
    fieldNotes: {
      search: '这组选择器演示「卡片列表 + 标题链接 + 图片属性」的常见搜索结果结构。',
      detail: 'seasonTitle 用 a@text 取季名称；episodeTitle / episodeLink 分别取分集标题和跳转地址。',
      play: 'videoSrc 写成 video source@src，适用于把地址放在 source 标签里的页面。',
    },
    createdAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'builtin_template_play',
    name: '通用播放模板',
    description: '演示搜索、详情到播放地址串联的完整字段，适合照着改造播放选择器。',
    siteUrl: PLACEHOLDER_SITE_URL,
    enabled: false,
    selectors: {
      search: {
        urlTemplate: '{site}/results?query={keyword}',
        list: 'ul.results > li',
        title: 'a.result-title',
        link: 'a.result-title@href',
        cover: 'img.thumb@src',
        year: '.year',
        region: '.region',
        version: '.version',
      },
      detail: {
        seasons: '.seasons button',
        seasonTitle: 'text',
        episodes: '.episode-row',
        episodeTitle: 'a@text',
        episodeLink: 'a@href',
      },
      play: {
        videoSrc: 'video@src',
      },
    },
    fieldNotes: {
      search: 'urlTemplate 中的 {keyword} 会自动编码；三个字段组都必填，缺字段可留空字符串。',
      detail: 'seasons 与 episodes 都是 CSS 选择器；text 表示直接取当前元素的文字。',
      play: 'videoSrc 描述播放地址；导入后可逐项改成你实际看到的页面结构。',
    },
    createdAt: '2026-01-01T00:00:00Z',
  },
]

export default BUILTIN_TEMPLATES

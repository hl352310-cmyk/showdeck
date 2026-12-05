/**
 * 路由导航状态：滚动位置与首页搜索状态的 sessionStorage 读写。
 *
 * 全部键使用 drama_hub: 前缀，与项目其它本地存储键约定一致。
 * 存储失败（隐私模式 / 配额不足）时静默降级，绝不阻塞导航。
 */

const PREFIX = 'drama_hub:nav:'
const SCROLL_PREFIX = `${PREFIX}scroll:`
const SEARCH_KEY = `${PREFIX}search`

/**
 * 读取 sessionStorage 中的 JSON；任何异常都回退到默认值。
 * @param {string} key 存储键
 * @param {*} fallback 默认值
 * @returns {*} 解析结果或默认值
 */
function readJson(key, fallback) {
  try {
    const raw = window.sessionStorage.getItem(key)
    if (raw === null) {
      return fallback
    }
    const value = JSON.parse(raw)
    // 只要普通对象：数组等异常形态不能当成搜索状态使用，否则页面会读到错误结构。
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : fallback
  } catch (error) {
    return fallback
  }
}

/** 读取某个路径上次离开时的滚动位置；没有记录返回 null。 */
export function readScroll(pathname) {
  try {
    const raw = window.sessionStorage.getItem(`${SCROLL_PREFIX}${pathname}`)
    if (raw === null) {
      return null
    }
    const value = Number(raw)
    return Number.isFinite(value) && value >= 0 ? value : null
  } catch (error) {
    return null
  }
}

/** 保存某个路径当前的滚动位置。 */
export function writeScroll(pathname, scrollY) {
  try {
    const value = Number(scrollY)
    if (!Number.isFinite(value) || value < 0) {
      return
    }
    window.sessionStorage.setItem(`${SCROLL_PREFIX}${pathname}`, String(Math.floor(value)))
  } catch (error) {
    // 存储不可用时静默降级
  }
}

/** 读取首页搜索状态；首次访问返回空对象。 */
export function readSearchState() {
  return readJson(SEARCH_KEY, {})
}

/** 保存首页搜索状态（输入词、查询词、结果、提示、滚动位置等）。 */
export function writeSearchState(state) {
  try {
    window.sessionStorage.setItem(SEARCH_KEY, JSON.stringify(state || {}))
  } catch (error) {
    // 存储不可用时静默降级
  }
}

/** 清空首页搜索状态（用户主动清空输入时调用）。 */
export function clearSearchState() {
  try {
    window.sessionStorage.removeItem(SEARCH_KEY)
  } catch (error) {
    // 存储不可用时静默降级
  }
}

/** 路径对应的中文页面名，供切页播报使用。 */
export function pageLabel(pathname) {
  // 路由异常或从存储恢复的脏数据可能不是字符串，直接 startsWith 会抛错打断切页播报。
  const path = typeof pathname === 'string' ? pathname : ''
  if (path === '/') {
    return '首页'
  }
  if (path.startsWith('/calendar')) {
    return '日程页'
  }
  if (path.startsWith('/rules/market')) {
    return '规则仓库页'
  }
  if (path.startsWith('/rules/editor')) {
    return '规则编辑器页'
  }
  if (path.startsWith('/rules')) {
    return '规则页'
  }
  if (path.startsWith('/settings')) {
    return '设置页'
  }
  if (path.startsWith('/detail/')) {
    return '详情页'
  }
  if (path.startsWith('/play/')) {
    return '播放页'
  }
  return '页面'
}

import { createDefaultRule } from '../models/schemas.js'

/**
 * 规则导出 / 分享工具：只处理纯选择器和用户填写的站点地址。
 *
 * - 白名单导出：丢弃 source 等内部标记、创建时间与任何额外字段，不含本地路径或设置；
 * - 下载用 Blob + URL.createObjectURL，复制优先用 clipboard，失败时由页面提供手动复制文本框；
 * - 本服务不联网、不读写 localStorage，导入校验仍由 ruleService 负责。
 */

/** Windows 保留设备名，不能作为文件名（含扩展名时同样无效）。 */
const RESERVED_NAME = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i

/** 清洗文件名：去掉非法字符、首尾点空格与 Windows 保留名，限制长度。 */
export function sanitizeFileName(name) {
  const text = typeof name === 'string' ? name : ''
  const cleaned = text
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)
    // Windows 会自动去掉结尾的点和空格；提前处理避免出现「下载成功却找不到文件」
    .replace(/[. ]+$/g, '')
    .replace(/^[. ]+/g, '')
  if (!cleaned) {
    return '未命名规则'
  }
  // Windows 会先去掉点号前的空格再匹配设备名，「CON .json」同样会落到 CON 设备。
  const baseName = cleaned.split('.')[0].trim()
  return RESERVED_NAME.test(baseName) ? `_${cleaned}` : cleaned
}

/** 只保留规则字段与三组选择器里已知的选择器字段。 */
export function toExportRule(rule) {
  if (rule === null || typeof rule !== 'object' || Array.isArray(rule)) {
    throw new Error('规则内容异常，无法导出。')
  }
  const defaults = createDefaultRule()
  const selectors = rule.selectors !== null && typeof rule.selectors === 'object' && !Array.isArray(rule.selectors)
    ? rule.selectors
    : {}

  const pickGroup = (groupName) => {
    const template = defaults.selectors[groupName]
    const group = selectors[groupName] !== null && typeof selectors[groupName] === 'object' && !Array.isArray(selectors[groupName])
      ? selectors[groupName]
      : {}
    const result = {}
    for (const field of Object.keys(template)) {
      result[field] = typeof group[field] === 'string' ? group[field] : ''
    }
    return result
  }

  return {
    id: typeof rule.id === 'string' ? rule.id : '',
    name: typeof rule.name === 'string' ? rule.name : '未命名规则',
    siteUrl: typeof rule.siteUrl === 'string' ? rule.siteUrl : '',
    enabled: rule.enabled !== false,
    selectors: {
      search: pickGroup('search'),
      detail: pickGroup('detail'),
      play: pickGroup('play'),
    },
  }
}

/** 生成可直接下载 / 复制的 JSON 文本。 */
export function toExportJson(rules) {
  const payload = Array.isArray(rules) ? rules.map(toExportRule) : toExportRule(rules)
  return JSON.stringify(payload, null, 2)
}

/** 单条规则的导出文件名与内容。 */
export function buildExport(rule) {
  const source = Array.isArray(rule) && rule.length === 1 ? rule[0] : rule
  const name = source && typeof source === 'object' ? source.name : ''
  return {
    filename: `drama-hub-rule-${sanitizeFileName(name)}.json`,
    json: toExportJson(source),
  }
}

/** 全部规则的导出文件名与内容。 */
export function buildExportAll(rules) {
  const list = Array.isArray(rules) ? rules : []
  return {
    filename: `drama-hub-rules-${toDateKey(new Date())}.json`,
    json: toExportJson(list),
  }
}

/** 本地 YYYY-MM-DD，用于导出文件名。 */
function toDateKey(date) {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

/** 触发浏览器下载；不支持时抛中文 Error。 */
export function downloadJsonFile(filename, json) {
  if (
    typeof document === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    throw new Error('当前浏览器不支持文件下载，请使用「复制 JSON」分享。')
  }
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.style.display = 'none'
  document.body.appendChild(link)
  try {
    link.click()
  } finally {
    document.body.removeChild(link)
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}

/**
 * 复制文本到剪贴板；优先用 clipboard API，失败时尝试 execCommand。
 * 两者都失败时抛中文 Error，由页面展示可手动选中的文本框。
 */
export async function copyText(text) {
  if (typeof text !== 'string' || text === '') {
    throw new Error('没有可复制的内容。')
  }
  if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch (error) {
      console.warn('剪贴板 API 复制失败，尝试兼容方式：', error)
    }
  }
  if (typeof document !== 'undefined') {
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.top = '-1000px'
    area.style.opacity = '0'
    document.body.appendChild(area)
    let copied = false
    try {
      area.select()
      copied = document.execCommand('copy')
    } catch (error) {
      copied = false
    } finally {
      document.body.removeChild(area)
    }
    if (copied) {
      return true
    }
  }
  throw new Error('复制失败，请在下方文本框中手动选中并复制。')
}

/** 文件大小上限：2 MB，避免误选大文件卡住界面。 */
const MAX_FILE_BYTES = 2 * 1024 * 1024

/**
 * 读取用户选择的 .json 文件文本。
 * size 只是浏览器的提示值，可能被改写成字符串或缺失；读完再按实际文本长度拦一道，
 * 保证任何路径（file.text / FileReader）都不会把超大内容交给 JSON.parse 卡住界面。
 */
export async function readFileText(file) {
  if (!file) {
    throw new Error('没有选择文件，请重新选择。')
  }
  const declaredSize = Number(file.size)
  if (Number.isFinite(declaredSize) && declaredSize > MAX_FILE_BYTES) {
    throw new Error('文件超过 2 MB，请选择规则 JSON 文件。')
  }
  let text = ''
  if (typeof file.text === 'function') {
    text = await file.text()
  } else {
    text = await new Promise((resolve, reject) => {
      try {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result || ''))
        reader.onerror = () => reject(new Error('文件读取失败，请重试。'))
        reader.readAsText(file, 'utf-8')
      } catch (error) {
        reject(new Error('文件读取失败，请重试。'))
      }
    })
  }
  if (typeof text === 'string' && text.length > MAX_FILE_BYTES) {
    throw new Error('文件内容超过 2 MB，请选择较小的规则 JSON 文件。')
  }
  return text
}

const ruleShareService = {
  sanitizeFileName,
  toExportRule,
  toExportJson,
  buildExport,
  buildExportAll,
  downloadJsonFile,
  copyText,
  readFileText,
}
export default ruleShareService

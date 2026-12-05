/**
 * showdeck 桌面端主进程（Electron）。
 *
 * 设计：
 * - 主进程内嵌启动本地 Express（复用 server/index.js 的全部 API 与 SSRF 防护），
 *   并让它托管构建后的前端 dist，页面与 /api 同 origin，无需 Vite 代理。
 * - 使用随机端口，避免与用户机器上其它程序占用 3000 冲突。
 * - 不修改任何业务代码、不内置片源、不收集数据、不联网回传。
 */

const { app, BrowserWindow, shell, dialog } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const { pathToFileURL } = require('node:url')

let backend = null
let mainWindow = null

/** 定位前端静态目录：打包后在 resources/dist，开发时为项目根的 dist。 */
function resolveDistDir() {
  const candidates = [
    path.join(process.resourcesPath || '', 'dist'),
    path.join(__dirname, '..', 'dist'),
  ]
  return candidates.find((dir) => {
    try {
      return fs.existsSync(path.join(dir, 'index.html'))
    } catch {
      return false
    }
  }) || candidates[0]
}

/** 内嵌启动后端，返回实际监听端口。 */
async function startBackend(staticDir) {
  // 打包后 __dirname 在 app.asar/electron 内，server 可能被解包到 app.asar.unpacked。
  // 依次尝试：解包目录 → asar 内目录，确保在两种模式下都能找到后端入口。
  const roots = [
    path.join(__dirname, '..', 'server', 'index.js'),
    path.join(process.resourcesPath || '', 'app.asar.unpacked', 'server', 'index.js'),
  ]
  for (const candidate of roots) {
    try {
      const mod = await import(pathToFileURL(candidate).href)
      if (typeof mod.startServer === 'function') {
        return await mod.startServer({ staticDir, port: 0 }) // 0 = 系统分配空闲端口
      }
    } catch {
      // 尝试下一个候选路径
    }
  }
  throw new Error('找不到可启动的本地后端入口。')
}

async function createWindow() {
  const distDir = resolveDistDir()
  try {
    const result = await startBackend(distDir)
    backend = result.server
    const url = `http://127.0.0.1:${result.port}/`

    mainWindow = new BrowserWindow({
      width: 1280,
      height: 800,
      minWidth: 900,
      minHeight: 600,
      title: 'showdeck 剧集聚合',
      backgroundColor: '#101018',
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    })

    mainWindow.loadURL(url)

    // 外部链接用系统浏览器打开，不在应用窗口内导航。
    mainWindow.webContents.setWindowOpenHandler(({ url: target }) => {
      if (/^https?:/i.test(target)) {
        shell.openExternal(target)
      }
      return { action: 'deny' }
    })

    mainWindow.on('closed', () => {
      mainWindow = null
    })
  } catch (error) {
    dialog.showErrorBox(
      '启动失败',
      `本地服务未能启动：${error && error.message ? error.message : String(error)}\n请检查是否被安全软件拦截后重试。`,
    )
    app.quit()
  }
}

app.whenReady().then(createWindow)

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow()
  }
})

app.on('before-quit', () => {
  if (backend && typeof backend.close === 'function') {
    backend.close()
  }
})

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8')

describe('Windows 单文件打包配置守护', () => {
  it('主进程入口与构建脚本齐全', () => {
    assert.ok(fs.existsSync(path.join(root, pkg.main)))
    assert.match(pkg.scripts['electron:dev'], /npm run build/)
    assert.match(pkg.scripts['electron:dev'], /electron \./)
    assert.match(pkg.scripts.package, /electron-builder --win --x64/)
    assert.match(pkg.scripts['package:dir'], /--dir/)
  })

  it('打包资源包含后端、静态资源与共享校验模块', () => {
    const included = pkg.build.files.join('|')
    for (const required of ['electron/**/*', 'server/**/*', 'src/models/**/*']) {
      assert.ok(included.includes(required), `打包文件清单缺少 ${required}`)
    }
    assert.deepEqual(pkg.build.extraResources, [{ from: 'dist', to: 'dist' }])
    assert.ok(pkg.build.asarUnpack.includes('server/**/*'))
  })

  it('目标是免安装的 Windows x64 单文件，产物名带中文可读版本号', () => {
    assert.equal(pkg.build.win.target[0].target, 'portable')
    assert.equal(pkg.build.win.target[0].arch[0], 'x64')
    assert.match(pkg.build.win.artifactName, /showdeck-\$\{version\}-portable-\$\{arch\}\.\$\{ext\}/)
  })

  it('主进程开启最小权限并复用本地后端与 dist', () => {
    const main = read('electron/main.cjs')
    for (const line of ['contextIsolation: true', 'nodeIntegration: false', 'sandbox: true']) {
      assert.ok(main.includes(line), `主进程缺少安全配置：${line}`)
    }
    assert.match(main, /startServer\(\{ staticDir, port: 0 \}\)/)
    assert.match(main, /path\.join\(process\.resourcesPath \|\| '', 'dist'\)/)
  })

  it('README 写明单文件版的使用方式', () => {
    const readme = read('README.md')
    assert.match(readme, /单文件版/)
    assert.match(readme, /双击即可运行/)
  })
})

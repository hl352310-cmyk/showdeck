import express from 'express'
import cors from 'cors'

// 本地后端入口。T0 阶段只提供健康检查；T2 会在这里补 search/detail/play 三个接口。
const app = express()
const PORT = Number(process.env.PORT) || 3000

app.use(cors())
app.use(express.json())

/**
 * 健康检查：确认后端进程已经正常启动。
 * 统一响应格式：{ code, data, message }，code = 0 表示成功。
 */
app.get('/api/health', (req, res) => {
  res.json({ code: 0, data: 'ok', message: 'ok' })
})

// 还没实现的 /api 路径也返回统一格式，避免前端收到一段 HTML 难以排查。
app.use('/api', (req, res) => {
  res.status(404).json({ code: 404, data: null, message: '接口不存在，请检查请求地址。' })
})

// 兜底错误处理：只把中文提示返回前端，详细堆栈留在本地控制台。
app.use((error, req, res, next) => {
  console.warn('后端处理请求时出错：', error)
  if (res.headersSent) {
    next(error)
    return
  }
  res.status(500).json({ code: 500, data: null, message: '服务暂时不可用，请稍后重试。' })
})

app.listen(PORT, () => {
  console.log(`剧集聚合本地后端已启动：http://localhost:${PORT}`)
})

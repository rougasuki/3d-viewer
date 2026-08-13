# 并发处理功能使用指南

## 概述

系统已支持多页面并发处理，您可以同时打开多个浏览器标签页，每个页面独立运行，互不干扰。

## 快速开始

```bash
# 启动服务器
python main.py
```

然后打开多个浏览器标签页访问 `http://localhost:5000`

## 新增文件

| 文件 | 说明 |
|------|------|
| `session_manager.py` | 会话管理器，负责创建、销毁和清理会话 |
| `visualization_server.py` | 并发版可视化服务器，支持多实例 |
| `socket_handlers.py` | 并发版WebSocket处理器，支持会话隔离 |
| `api_routes.py` | 并发版REST API，支持会话管理 |
| `main.py` | 主入口，已更新为并发版本 |

## 核心改进

### 1. 会话隔离

每个页面连接时自动分配唯一会话ID：
```javascript
const socket = io('http://localhost:5000', {
    query: { session_id: 'xxx' }
});
```

### 2. 房间通信

WebSocket使用rooms隔离不同会话的消息：
```python
# 发送到特定会话
socketio.emit('video_frame', {'frame': frame}, room=session_id)
```

### 3. 自动清理

- 默认30分钟超时自动清理空闲会话
- 后台线程定期检查并清理过期会话
- 客户端断开连接时自动减少计数

## API端点

```bash
# 会话管理
GET  /api/sessions           # 列出所有会话
POST /api/sessions           # 创建新会话
GET  /api/sessions/{id}      # 获取会话信息
DELETE /api/sessions/{id}    # 销毁会话

# 服务器监控
GET /api/status              # 服务器状态
GET /api/health              # 健康检查
GET /api/stats               # 详细统计
```

## 配置文件

在 `main.py` 中配置：

```python
MAX_WORKERS = 10      # 最大工作器数量
SESSION_TIMEOUT = 1800 # 会话超时时间（秒）
MAX_SESSIONS = 50     # 最大会话数
```

## 性能

- 每个会话占用独立VTK渲染实例
- 推荐最多10-20个并发会话
- 渲染和命令处理在独立线程中


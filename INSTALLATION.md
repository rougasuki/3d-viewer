# 3D医学可视化系统 - 安装指南

## 目录

- [系统简介](#系统简介)
- [系统要求](#系统要求)
- [环境准备](#环境准备)
- [安装步骤](#安装步骤)
- [启动方式](#启动方式)
- [数据准备](#数据准备)
- [常见问题](#常见问题)
- [故障排除](#故障排除)

---

## 系统简介

本系统是一个基于Web的3D医学影像可视化平台，支持CT数据的3D重建、多平面切片显示、器官分割可视化等功能。

### 主要功能

- **3D器官渲染**：支持肝脏、肾脏、肺部、脑部等多个器官系统的3D可视化
- **多任务视图**：支持按任务类型（total/liver/kidney/lung/brain）切换显示
- **CT切片显示**：支持轴向、冠状、矢状三个切面的实时显示
- **器官透明度控制**：支持三级透明度切换
- **实时交互**：3D模型的旋转、缩放、平移等操作
- **WebSocket通信**：前后端实时双向通信
- **多用户支持**：支持多个患者同时查看和管理
- **二维码分享**：支持局域网内扫码访问

---

## 系统要求

### 操作系统

| 系统 | 版本要求 | 备注 |
|------|----------|------|
| Windows | 10/11 | 推荐使用 |
| Linux | Ubuntu 20.04+ | 需要图形界面 |
| macOS | 11+ | 需要配置X11 |

### 硬件要求

| 组件 | 最低要求 | 推荐配置 |
|------|----------|----------|
| CPU | 多核处理器 | 4核及以上 |
| 内存 | 8GB | 16GB或更高 |
| 显卡 | 支持OpenGL 3.2+ | 独立显卡，推荐4GB显存 |
| 存储 | 2GB可用空间 | SSD优先 |
| 网络 | 百兆网络 | 千兆网络（多用户环境） |

### 软件依赖

| 软件 | 最低版本 | 推荐版本 | 用途 |
|------|----------|----------|------|
| Python | 3.8 | 3.10/3.11 | 后端服务 |
| Node.js | 16.x | 18.x/20.x | 前端构建 |
| pip | 21.0 | 最新版本 | Python包管理 |
| npm | 7.0 | 9.x/10.x | Node包管理 |
| Git | 2.0 | 最新版本 | 版本控制（可选） |

---

## 环境准备

### 1. 安装Python

#### Windows系统

1. 访问 [Python官网](https://www.python.org/downloads/)
2. 下载 Python 3.10 或 3.11 安装包（推荐3.10）
3. 运行安装程序
4. **重要**：勾选 `Add Python to PATH` 选项
5. 点击 `Install Now`

```cmd
# 验证Python安装
python --version
pip --version
```

#### Linux系统（Ubuntu/Debian）

```bash
# 安装Python和pip
sudo apt update
sudo apt install python3 python3-pip python3-venv

# 验证安装
python3 --version
pip3 --version
```

#### macOS系统

```bash
# 使用Homebrew安装
brew install python@3.10

# 或从官网下载安装包
# https://www.python.org/downloads/macos/
```

### 2. 安装Node.js

#### Windows系统

1. 访问 [Node.js官网](https://nodejs.org/)
2. 下载 LTS 版本（18.x 或 20.x）
3. 运行安装程序
4. 验证安装：
```cmd
node --version
npm --version
```

#### Linux系统（Ubuntu/Debian）

```bash
# 使用NodeSource仓库
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs

# 验证安装
node --version
npm --version
```

#### macOS系统

```bash
# 使用Homebrew安装
brew install node@20

# 验证安装
node --version
npm --version
```


```

---

## 安装步骤

### 步骤1：克隆或下载项目

```cmd


# 解压文件夹
# 解压后进入项目目录
cd 3d_viewer
```

### 步骤2：创建Python虚拟环境（强烈推荐）

```cmd
# 进入项目目录
cd D:\project\3d_viewer

# 创建虚拟环境
python -m venv venv

# 激活虚拟环境
venv\Scripts\activate

# 验证激活成功（应看到 (venv) 前缀）
python --version
```

> **注意**：虚拟环境可以隔离项目依赖，避免与系统其他Python项目冲突。

### 步骤3：安装Python依赖

#### 方式一：使用requirements.txt（推荐）

```cmd
# 确保虚拟环境已激活
pip install --upgrade pip

# 安装依赖
pip install -r requirements.txt
```

#### 方式二：逐个安装

```cmd
pip install flask==3.0.0
pip install flask-socketio==5.3.6
pip install eventlet==0.33.3
pip install numpy==1.26.2
pip install vtk==9.3.1
pip install opencv-python==4.8.1.78
pip install nibabel==3.2.2
pip install pydicom==2.4.3
pip install python-socketio==5.9.0
pip install python-engineio==4.8.0
pip install pillow==10.1.0
pip install requests==2.31.0
pip install python-dotenv==1.0.0
```

#### VTK安装问题解决

如果`pip install vtk`失败，尝试以下方法：

```cmd
# 方法1：从PyPI安装
pip install vtk

# 方法2：使用预编译wheel（推荐Windows）
pip install --no-index --find-links=https://wheels.lfd.uci.edu/~gohlke/pythonlibs/ vtk

# 方法3：使用conda（如果安装了Anaconda）
conda install -c conda-forge vtk

# 方法4：从源码编译（不推荐）
# pip install --no-binary=vtk vtk
```

### 步骤4：安装Node.js前端依赖

```cmd
# 确保在项目根目录
cd D:\project\3d_viewer

# 安装npm依赖
npm install
```

> **注意**：首次安装可能需要几分钟时间，取决于网络速度。

### 步骤5：验证安装

#### 验证Python环境

```cmd
# 进入项目目录并激活虚拟环境
cd D:\project\3d_viewer
venv\Scripts\activate

# 验证主要模块
python -c "import flask; print('Flask版本:', flask.__version__)"
python -c "import vtk; print('VTK版本:', vtk.vtkVersion.GetVTKVersion())"
python -c "import numpy; print('NumPy版本:', numpy.__version__)"
python -c "import nibabel; print('nibabel版本:', nibabel.__version__)"
python -c "from flask_socketio import SocketIO; print('Flask-SocketIO 安装成功')"
```

#### 验证Node.js环境

```cmd
cd D:\project\3d_viewer
node --version
npm --version

# 检查node_modules是否已创建
ls node_modules
```

---

## 启动方式

### 方式一：分别启动前后端服务（推荐用于开发）

**终端1：启动后端渲染服务**

```cmd
cd D:\project\3d_viewer
venv\Scripts\activate
python main.py
```

预期输出：
```
============================================================
启动医学影像3D可视化服务（重构版）...
============================================================

============================================================
服务地址: http://0.0.0.0:5000
状态页面: http://localhost:5000/api/status
============================================================
```

**终端2：启动前端静态服务器**

```cmd
cd D:\project\3d_viewer
npm run server
```

或使用Node直接运行：
```cmd
cd D:\project\3d_viewer
node server.js
```

预期输出：
```
╔════════════════════════════════════════════════════════════╗
║  3D医学可视化系统 - 本地服务器                             ║
║  Medical 3D Visualization System - Local Server           ║
╠════════════════════════════════════════════════════════════╣
║  服务器已启动                                              ║
║                                                            ║
║  本机访问:                                                 ║
║    http://localhost:8080                                   ║
║                                                            ║
║  局域网访问:                                                ║
║    http://<您的IP>:8080                                    ║
╚════════════════════════════════════════════════════════════╝
```

### 方式二：使用Webpack开发服务器

```cmd
cd D:\project\3d_viewer
npm run dev
```

这将启动热重载的开发服务器，支持自动刷新和热模块替换。

### 方式三：生产环境构建

```cmd
# 构建前端资源
cd D:\project\3d_viewer
npm run build

# 构建后的文件位于 dist/ 目录
```

### 方式四：使用NPM脚本启动（显示说明）

```cmd
cd D:\project\3d_viewer
npm run dev:full
```

输出提示：
```
启动前后端分离开发环境...
请在两个终端分别运行:
1. npm run backend (后端渲染服务，端口5000)
2. npm run server (前端静态服务，端口8080)
```

### 访问系统

启动服务后，打开浏览器访问：

| 地址 | 说明 |
|------|------|
| http://localhost:8080 | 主控制台页面 |
| http://localhost:5000/api/status | API状态检查 |

---

## 数据准备

### 患者数据格式

系统需要特定格式的患者数据才能正常显示。

### 目录结构

```
患者文件夹/
├── CT.nii.gz              # 必须：CT扫描数据（NIfTI格式）
├── info.json               # 可选：患者信息JSON文件
└── total_final_vtp_cache/  # 必须：3D模型缓存文件夹
    ├── 1.vtp               # 标签1的3D模型
    ├── 2.vtp               # 标签2的3D模型
    ├── 3.vtp
    └── ...
```

### VTP文件命名规则

- 文件名格式：`{label_id}.vtp`
- 例如：`1.vtp`, `2.vtp`, `100.vtp`
- `label_id` 对应 TotalSegmentator 的标签编号

### 示例数据

项目已包含示例数据，位于 `demo_patients/` 目录：

```
demo_patients/
├── Patient_001/               # 患者001完整数据
│   ├── CT.nii.gz             # CT数据
│   ├── info.json             # 患者信息
│   └── total_final_vtp_cache/
│       ├── 1.vtp             # 脾脏
│       ├── 2.vtp             # 右肾
│       └── ... (160+个文件)
├── Patient_003/               # 患者003
├── lfy/                       # 简化的示例数据
└── llx/                       # 简化的示例数据
```

### info.json 文件格式

```json
{
  "patient_id": "Patient_001",
  "patient_name": "张三",
  "scan_date": "2024-01-15",
  "modality": "CT",
  "description": "腹部CT扫描"
}
```

### 器官标签映射

系统支持以下主要器官：

| 标签ID | 器官名称 | 类别 |
|--------|----------|------|
| 1 | 脾脏 | 腹部器官 |
| 2 | 右肾 | 腹部器官 |
| 3 | 左肾 | 腹部器官 |
| 5 | 肝脏 | 腹部器官 |
| 7 | 胰腺 | 腹部器官 |
| 10-14 | 肺部各叶 | 胸部器官 |
| 51 | 心脏 | 胸部器官 |
| 90 | 大脑 | 脑部器官 |
| 91 | 颅骨 | 脑部器官 |
| 122-129 | 肝段 | 腹部器官 |
| 200-214 | 肾段 | 腹部器官 |

详细映射请参考 `class_map.py` 文件。

### 自定义数据导入

1. 将患者数据文件夹放入 `demo_patients/` 目录
2. 确保目录结构正确
3. 刷新页面即可看到新患者

---

## 常见问题

### Q1: pip安装vtk失败怎么办？

**问题原因**：VTK需要从源码编译，可能缺少编译工具。

**解决方案**：

```cmd
# 方法1：使用预编译wheel（推荐）
pip install --no-index --find-links=https://wheels.lfd.uci.edu/~gohlke/pythonlibs/ vtk

# 方法2：使用conda安装
conda install -c conda-forge vtk

# 方法3：安装Visual Studio Build Tools
# 1. 下载 Visual Studio Build Tools
# 2. 安装 "使用C++的桌面开发" 工作负载
# 3. 然后尝试 pip install vtk
```

### Q2: WebSocket连接失败？

**问题表现**：页面显示"连接失败"或持续加载。

**解决方案**：

1. 检查后端服务是否启动：
   ```cmd
   curl http://localhost:5000/api/status
   ```

2. 检查端口是否被占用：
   ```cmd
   netstat -ano | findstr :5000
   ```

3. 检查防火墙设置：
   - Windows：允许Python通过防火墙
   - Linux：`sudo ufw allow 5000`

4. 查看后端日志中的错误信息

### Q3: 页面显示空白？

**问题表现**：打开页面后没有任何内容显示。

**解决方案**：

1. 打开浏览器开发者工具（F12）
2. 检查Console中的错误信息
3. 常见原因：
   - 前端资源未正确加载
   - WebSocket地址配置错误
   - 浏览器兼容性问题

4. 尝试使用其他浏览器（推荐Chrome或Firefox）

### Q4: 内存不足？

**问题表现**：加载数据时系统变慢或崩溃。

**解决方案**：

1. 关闭其他占用内存的程序
2. 减少同时加载的患者数量
3. 使用低分辨率模式
4. 增加虚拟内存：
   - Windows：系统属性 -> 高级 -> 性能设置 -> 高级 -> 更改

### Q5: 3D渲染不流畅？

**问题表现**：旋转、缩放等操作卡顿。

**解决方案**：

1. 更新显卡驱动程序
2. 确保使用独立显卡（如果可用）
3. 在显卡控制面板中：
   - 添加Python程序
   - 设置使用独立显卡
4. 降低渲染质量：
   - 修改 `config.py` 中的 `RENDER_CONFIG`

### Q6: 找不到患者数据？

**问题表现**：系统提示找不到患者或数据为空。

**解决方案**：

1. 检查患者文件夹结构：
   ```
   患者文件夹/
   ├── CT.nii.gz              # 必须存在
   └── total_final_vtp_cache/
       └── *.vtp              # 必须至少有一个.vtp文件
   ```

2. 确认路径正确：
   - 默认数据路径：`demo_patients/`
   - 可通过界面选择自定义路径

3. 检查文件权限：
   - 确保文件夹可读

### Q7: 端口被占用？

**问题表现**：启动时提示"端口已被占用"。

**解决方案**：

1. 查找占用端口的进程：
   ```cmd
   # Windows
   netstat -ano | findstr :5000
   # 或
   tasklist | findstr <PID>
   ```

2. 结束占用端口的进程：
   ```cmd
   taskkill /PID <PID> /F
   ```

3. 或修改端口配置：
   - 后端端口：`main.py` 中的 `port = 5000`
   - 前端端口：`server.js` 中的 `PORT = 8080`

---

## 故障排除

### 启动前检查清单

- [ ] Python 3.8+ 已安装并添加到PATH
- [ ] Node.js 已安装
- [ ] 虚拟环境已创建并激活
- [ ] Python依赖已安装（特别是VTK）
- [ ] npm依赖已安装
- [ ] 端口5000和8080未被占用
- [ ] 防火墙允许访问端口
- [ ] 示例数据存在且格式正确

### 调试模式

如需调试后端服务：

```cmd
cd D:\project\3d_viewer
venv\Scripts\activate

# 使用Flask调试模式
set FLASK_DEBUG=1
python main.py
```

### 查看日志

- 后端日志：查看终端输出
- 浏览器控制台：F12 -> Console
- 网络请求：F12 -> Network

### 获取帮助

如遇到问题，请提供以下信息：

1. 操作系统版本
2. Python版本：`python --version`
3. Node.js版本：`node --version`
4. 错误完整信息
5. 复现步骤

---

## 生产环境部署

### 使用Gunicorn（Linux）

```bash
# 安装gunicorn
pip install gunicorn eventlet

# 启动服务
gunicorn -k eventlet -w 4 -b 0.0.0.0:5000 main:app
```

### 使用Nginx反向代理

```nginx
server {
    listen 80;
    server_name your-domain.com;

    # 前端静态文件
    location / {
        root /path/to/3d_viewer/dist;
        try_files $uri $uri/ /index.html;
    }

    # 后端API
    location /api {
        proxy_pass http://127.0.0.1:5000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
    }

    # WebSocket
    location /socket.io {
        proxy_pass http://127.0.0.1:5000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
    }
}
```

### Docker部署（可选）

```dockerfile
FROM python:3.10-slim

WORKDIR /app

# 安装系统依赖
RUN apt-get update && apt-get install -y \
    libgl1-mesa-glx \
    libglib2.0-0 \
    libsm6 \
    libxext6 \
    libxrender1 \
    && rm -rf /var/lib/apt/lists/*

# 复制依赖文件
COPY requirements.txt .

# 安装Python依赖
RUN pip install --no-cache-dir -r requirements.txt

# 复制项目文件
COPY . .

# 暴露端口
EXPOSE 5000

# 启动命令
CMD ["python", "main.py"]
```

---

## 版本兼容性

| 组件 | 推荐版本 | 最低版本 | 备注 |
|------|----------|----------|------|
| Python | 3.10.x | 3.8.x | 推荐3.10或3.11 |
| Flask | 3.0.0 | 2.0.0 | |
| Flask-SocketIO | 5.3.6 | 5.0.0 | |
| eventlet | 0.33.3 | 0.31.0 | WebSocket异步支持 |
| NumPy | 1.26.2 | 1.20.0 | |
| VTK | 9.3.1 | 9.0.0 | 3D渲染核心 |
| OpenCV | 4.8.1.78 | 4.0.0 | 图像编码 |
| nibabel | 3.2.2 | 3.0.0 | NIfTI文件读取 |
| Node.js | 18.x | 16.x | 前端构建 |
| npm | 9.x | 7.x | |

---

## 并发处理支持（v2.0 新功能）

本系统支持多页面并发处理，您可以同时打开多个浏览器标签页或窗口，每个页面独立运行，互不干扰。

### 主要特性

#### 1. 多会话隔离

- **独立会话**：每个浏览器标签页拥有独立的会话ID
- **资源隔离**：不同会话之间的3D渲染实例完全隔离
- **状态独立**：每个会话可以加载不同的患者数据

#### 2. 自动资源管理

- **会话超时**：默认30分钟无操作自动清理空闲会话
- **动态扩展**：支持最多50个并发会话
- **负载均衡**：自动分配计算资源

#### 3. 实时状态监控

- **API监控**：通过API实时查看会话状态
- **健康检查**：服务器健康状态监控
- **统计信息**：会话数量、活跃用户等统计

### API接口

#### 会话管理

```bash
# 获取所有会话列表
GET /api/sessions

# 创建新会话
POST /api/sessions
Content-Type: application/json
{
    "page_id": "page_001",        // 可选，页面标识符
    "patient_path": "demo_patients/Patient_003",  // 可选，患者路径
    "task_name": "total"          // 可选，任务类型
}

# 获取会话信息
GET /api/sessions/{session_id}

# 销毁会话
DELETE /api/sessions/{session_id}
```

#### 可视化控制（会话级别）

```bash
# 启动会话可视化
POST /api/sessions/{session_id}/visualization
Content-Type: application/json
{
    "patient_path": "demo_patients/Patient_003",
    "task_name": "total"
}

# 启动流式传输
POST /api/sessions/{session_id}/streaming

# 停止流式传输
DELETE /api/sessions/{session_id}/streaming

# 发送控制命令
POST /api/sessions/{session_id}/command
Content-Type: application/json
{
    "command": "rotate",
    "params": {"azimuth": 10, "elevation": 5}
}
```

#### 服务器监控

```bash
# 服务器状态
GET /api/status

# 健康检查
GET /api/health

# 服务器统计
GET /api/stats
```

### WebSocket事件（会话级别）

#### 连接时指定会话

```javascript
// 连接到特定会话
const socket = io('http://localhost:5000', {
    query: {
        session_id: 'your-session-id',
        page_id: 'page_001'
    }
});
```

#### 会话管理事件

```javascript
// 创建会话
socket.emit('create_session', {
    page_id: 'page_001',
    patient_path: 'demo_patients/Patient_003',
    task_name: 'total'
});

// 加载患者数据
socket.emit('load_patient', {
    session_id: 'your-session-id',  // 可选，会自动使用连接时指定的session_id
    patient_path: 'demo_patients/Patient_003',
    task_name: 'total'
});

// 获取会话信息
socket.emit('get_session_info', {
    session_id: 'your-session-id'
});

// 销毁会话
socket.emit('destroy_session', {
    session_id: 'your-session-id'
});
```

#### 可视化控制事件

所有可视化控制事件现在都支持会话隔离：

```javascript
// 开始流式传输（指定会话）
socket.emit('start_streaming', {
    session_id: 'your-session-id'
});

// 停止流式传输
socket.emit('stop_streaming', {
    session_id: 'your-session-id'
});

// 设置渲染窗口大小
socket.emit('set_render_size', {
    session_id: 'your-session-id',
    width: 800,
    height: 800
});

// 发送控制命令
socket.emit('control_command', {
    session_id: 'your-session-id',
    command: 'rotate',
    params: {azimuth: 10}
});

// 设置标签透明度
socket.emit('set_label_opacity', {
    session_id: 'your-session-id',
    index: 0,
    click_count: 1
});
```

### 响应事件（房间隔离）

所有响应事件都会发送到对应会话的房间（room）：

```javascript
// 会话创建响应
socket.on('session_created', (data) => {
    console.log('会话ID:', data.session_id);
    console.log('工作器ID:', data.worker_id);
});

// 患者加载响应（发送到会话房间）
socket.on('patient_loaded', (data) => {
    console.log('加载结果:', data.success);
    console.log('患者名称:', data.patient_info?.name);
});

// 流式传输状态
socket.on('streaming_status', (data) => {
    console.log('流式传输状态:', data.status);
});

// 视频帧（发送到会话房间）
socket.on('video_frame', (data) => {
    console.log('收到视频帧');
});
```

### 配置选项

在 `main.py` 中可以配置并发参数：

```python
# 最大并发会话数（默认50）
MAX_WORKERS = 10  # 每个会话的工作器数量

# 会话超时时间（秒，默认30分钟）
SESSION_TIMEOUT = 1800

# 最大会话数量
MAX_SESSIONS = 50

# 清理间隔（秒，默认60秒）
CLEANUP_INTERVAL = 60
```

### 使用场景

#### 场景1：比较不同患者

1. 打开两个浏览器标签页
2. 第一个标签页加载 `Patient_001`
3. 第二个标签页加载 `Patient_003`
4. 两侧可以独立查看和比较

#### 场景2：多视角查看

1. 打开标签页A，使用轴向视图查看患者
2. 打开标签页B，使用冠状视图查看同一患者
3. 两侧独立操作，不相互影响

#### 场景3：教学演示

1. 主治医生打开主会话
2. 实习医生打开从会话（可选择只读模式）
3. 医生操作时，实习生可以实时观看

### 性能考虑

- **内存**：每个会话占用独立的VTK渲染实例，建议最多10-20个并发会话
- **CPU**：渲染和命令处理在独立线程中，不会相互阻塞
- **网络**：使用WebSocket rooms实现消息隔离，减少带宽占用

---

## 更新日志

### v2.0.0（2026年2月）

#### 新增功能

- **多会话支持**：每个页面/标签页有独立的会话
- **资源隔离**：不同会话之间的可视化实例互不干扰
- **自动清理**：空闲会话自动释放资源
- **负载均衡**：合理分配计算资源
- **实时监控**：会话状态和服务器统计API

#### API变更

- 新增 `/api/sessions` 系列端点
- 所有WebSocket事件支持 `session_id` 参数
- 新增服务器监控端点 `/api/health` 和 `/api/stats`

### v1.0.0（当前版本）

- 初始版本发布
- 支持3D器官可视化
- 支持CT切片显示
- WebSocket实时通信
- 多用户并发支持
- 二维码分享功能

---


**最后更新：2026年2月**


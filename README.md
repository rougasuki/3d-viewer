# 3D医学影像可视化系统

基于 Web 的 3D 医学影像可视化系统：后端使用 **Flask + Socket.IO + VTK** 进行无头 3D 渲染，将画面以 PNG 帧流推送到浏览器；前端使用原生 HTML/JavaScript 显示渲染结果并转发交互事件。

## 主要功能

- **3D 器官渲染**：支持肝脏、肾脏、肺部、脑部等器官系统的 3D 可视化
- **任务切换**：按任务类型（total/liver/kidney/lung/brain）切换显示不同器官
- **CT 切片显示**：支持轴向（Axial）、冠状（Coronal）、矢状（Sagittal）三个切面的实时显示
- **器官透明度控制**：三级透明度切换（隐藏 / 半透明 / 完全不透明）
- **实时交互**：旋转、缩放、平移（鼠标 + 触屏惯性）
- **多用户并发**：每个浏览器标签页为独立会话，资源互不干扰

## 架构

```
┌────────────────────────────────────────────┐
│  前端 (浏览器)                               │
│  index.html  主控制台 / patient.html 查看器 │
│  js/main.js  js/viewer.js                  │
└──────────────┬─────────────────────────────┘
               │ Socket.IO (PNG 帧流 + 交互事件)
┌──────────────▼─────────────────────────────┐
│  后端 (单进程 Flask)                         │
│  app.py          入口                       │
│  routes.py       REST API                   │
│  events.py       Socket.IO 事件             │
│  session_manager.py  会话管理               │
│  visualizer.py   VTK 无头渲染器             │
│  ct_processor.py CT 切片                    │
│  class_map.py    标签/颜色/任务映射          │
│  config.py       集中配置                    │
└──────────────┬─────────────────────────────┘
               ▼
        patients/<患者>/ (CT.nii.gz + *.vtp)
```

## 项目结构

```
3d_viewer/
├── app.py                  # 入口（Flask + SocketIO + 静态托管）
├── config.py               # 集中配置
├── class_map.py            # 标签映射、颜色、任务可见性/透明度
├── ct_processor.py         # CT 数据加载与切片
├── visualizer.py           # 无头 VTK 渲染器
├── session_manager.py      # 轻量会话管理
├── routes.py               # REST API
├── events.py               # Socket.IO 事件处理
├── requirements.txt        # Python 依赖
├── index.html              # 主控制台
├── patient.html            # 患者查看器
├── css/
│   ├── style.css
│   └── view.css
├── js/
│   ├── main.js
│   ├── viewer.js
│   └── lib/                # qrcode.min.js / socket.io.min.js
└── patients/               # 患者数据（每患者一个文件夹）
```

## 患者数据格式

```
Patient_XXX/
├── CT.nii.gz              # CT 数据（NIfTI 格式，也支持 DICOM 系列）
├── info.json              # 可选：患者信息
└── total_final_vtp_cache/ # VTP 模型缓存
    ├── 1.vtp              # 标签 1 的 3D 模型
    └── ...
```

VTP 文件名格式为 `{label_id}.vtp`，`label_id` 对应 TotalSegmentator 标签编号（详见 `class_map.py` 的 `LABEL_NAME_MAP`）。

## 环境要求

- Python 3.8+（推荐 3.10/3.11）
- 内存 8GB+，建议 16GB
- 无需显卡（后端离屏渲染）

## 安装

```cmd
cd D:\project\3d_viewer
python -m venv venv
venv\Scripts\activate
pip install -r requirements.txt
```

> VTK 安装失败时，可尝试 `conda install -c conda-forge vtk`。

## 启动

```cmd
python app.py
```

启动后访问 http://localhost:5000 即可（单进程同时提供页面、API 与 Socket.IO）。

## REST API

| 接口 | 方法 | 说明 |
|------|------|------|
| `/api/status` | GET | 服务状态与会话统计 |
| `/api/health` | GET | 健康检查 |
| `/api/stats` | GET | 会话统计 |
| `/api/patients` | GET | 患者列表 |
| `/api/scan-directory?path=` | GET | 扫描目录子文件夹 |
| `/api/server-ip` | GET | 当前服务访问地址（用于二维码） |

## Socket.IO 事件

| 事件 | 方向 | 说明 |
|------|------|------|
| `load_patient` | 客户端→服务端 | 加载患者数据 |
| `start_streaming` / `stop_streaming` | 客户端→服务端 | 开始/停止帧流 |
| `control_command` | 客户端→服务端 | 旋转/缩放/重置等控制命令 |
| `set_label_opacity` / `toggle_label_opacity_by_id` | 客户端→服务端 | 器官透明度切换 |
| `show_all_labels` / `show_organ_labels` | 客户端→服务端 | 显示全部/指定任务标签 |
| `request_ct_slice` | 客户端→服务端 | 请求 CT 切片 |
| `video_frame` | 服务端→客户端 | 3D 渲染帧（base64 PNG） |
| `ct_slice` | 服务端→客户端 | CT 切片（base64 PNG） |

## 扩展指南

- **新增器官标签**：在 `class_map.py` 的 `LABEL_NAME_MAP` 中添加编号与名称，必要时在 `ORGAN_COLORS` 添加颜色。
- **新增任务类型**：在 `TASK_LABEL_MAPS` 与 `TASK_VISIBLE_ORGANS` 中添加配置。
- **调整渲染参数**：在 `config.py` 中修改渲染尺寸与帧流间隔。

## 许可证

本项目仅供学习和研究使用。

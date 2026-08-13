# 3D 医学影像可视化系统 — 完整重构方案

## 目标
将当前混乱、过度设计、大量重复代码的项目重构为**单进程 Flask 统一服务**：结构简洁、可读性强、易维护、易扩展，并删除全部死代码与重复资源。**保留现有 UI/UX 与核心功能（后端 VTK 渲染 → PNG 帧流、CT 切片、器官透明度三级切换、任务切换）不变，仅重构实现。**

关键结论：前端实际由后端 VTK 无头渲染，通过 Socket.IO 推 base64 PNG 给 `<img>`，因此前端 vtk.js（2.5MB）从未真正使用，予以移除；异步模式统一为 `threading`（去掉 gevent/eventlet 及其 monkey-patch，避免与 VTK 原生库冲突，也修复当前 fresh-install 必崩的问题）。

---

## 一、目标目录结构（重构后）

```
3d_viewer/
├── app.py                  # 入口：Flask 工厂 + SocketIO(threading) + 静态托管
├── config.py               # 集中配置：数据目录/端口/渲染参数（去掉硬编码 E:\...）
├── class_map.py            # 唯一标签映射：label→名称/颜色、任务可见性/透明度（合并 class_map+color_config）
├── ct_processor.py         # CT 数据加载(NIfTI/DICOM) + 三视图切片
├── visualizer.py           # 无头 VTK 渲染器（合并 headless_visualizer + NiiObject/NiiLabel）
├── session_manager.py      # 轻量会话：socket_id → 会话(visualizer+流线程)，~150 行
├── routes.py               # REST API（合并 api_routes + server.js 的 /api/server-ip、/api/scan-directory）
├── events.py               # Socket.IO 事件处理（合并 socket_handlers）
├── requirements.txt        # 精简依赖
├── README.md               # 更新结构与启动说明
├── index.html              # 主控制台（保持不变，移除 vtk.js 引用）
├── patient.html            # 患者查看器（删除整段内联重复 JS，样式外置到 css/view.css）
├── css/style.css
├── css/view.css            # 接收 patient.html 的内联样式
├── js/main.js
├── js/viewer.js            # 轻量清理：删除死代码/重复逻辑，保留工作逻辑
├── js/lib/socket.io.min.js # 本地化 socket.io 客户端（不再依赖 CDN）
└── patients/ data/ ...     # 患者数据一律不动
```

---

## 二、各模块职责与要点

### app.py
- `create_app()`：Flask + 静态文件路由 + 注册 `routes` 蓝图 + 注册 `events`。
- `SocketIO(app, async_mode='threading', cors_allowed_origins='*')`，**不 monkey-patch**。
- 启动时初始化 `SessionManager`、绑定到蓝图（供路由访问）。
- 移除原 main.py 的 gevent 导入、`medical_visualization_service` 兼容逻辑、冗长打印横幅。

### config.py
- `BASE_DATA_DIR` 基于项目根目录（`os.path.dirname(__file__)` 下查找 `patients/`），不再写死 `E:\3d-nii-visualizer_test\...`。
- `HOST/PORT`、渲染尺寸、帧率（交互/空闲）、透明度三态、任务列表等集中于此。

### class_map.py（唯一数据源）
- 保留 `LABEL_NAME_MAP`（TotalSegmentator v1/v2 完整映射）与 `TASK_LABEL_MAPS`。
- 合并 `color_config.py` 的 `ORGAN_COLORS` + `get_color()`。
- 合并任务可见性/透明度逻辑（`get_task_config`、`get_organ_opacity`）。
- **删除**：`OrganCategory`/`LABEL_CATEGORY_MAP`/`get_label_category`/`is_vessel_label`/`is_lesion_label`（全项目无引用）、重复的 `class_map` 别名、双份 `get_default_colors()`。

### ct_processor.py
- 保留 NIfTI/DICOM 加载、`get_slice`/`get_dimensions`。
- **删除**文件末尾重复的 `_get_visible_organs_by_task`/`_get_organ_opacity_by_task`（改由 class_map 提供）。
- 精简冗余 print。

### visualizer.py（核心渲染器，替代 headless_visualizer.py）
- 移植 `HeadlessVisualizer` 全部功能，去掉 NiiObject/NiiLabel 中间层（改用普通 dataclass 或字典存 actor/property/name/organ_id）。
- 统一患者路径解析（绝对/相对/`viewer_` 前缀/`patients/` 前缀）收敛为一个函数。
- 保留：VTP 加载与排序、按任务过滤透明度、肾脏分段缩放、病灶分组切换、相机控制（旋转/缩放/重置/三视图）、裁剪平面、`get_render_image`（2x 超采样 PNG）、`get_ct_slice`。
- 修正明显 bug：`set_axial_view` 误调 coronal（改为真正的轴向），同时保证行为可预期。

### session_manager.py（大幅精简，替代 visualization_server.py）
- `Session`：持有 `visualizer`、患者信息、流式线程、停止事件、`render_lock`、帧统计。
- `SessionManager`：`{socket_id: Session}` 的字典，提供 `get_or_create / destroy / start_streaming / stop_streaming / process_command / trigger_render`。
- **删除**：WorkerStats、ThreadPoolExecutor、后台监控线程、清理线程、会话驱逐、多客户端共享、weakref、SessionLock 等 600+ 行未用机制。

### events.py（替代 socket_handlers.py）
- 精简事件处理，session 即 socket 连接；事件：`connect / disconnect / load_patient / start_streaming / stop_streaming / set_render_size / control_command / set_label_opacity / toggle_label_opacity_by_id / show_all_labels / show_organ_labels / request_ct_slice / get_patient_info / get_labels`。
- `connect` 不再每次连接创建 session；`load_patient` 时按 socket 惰性创建会话。
- 统一路径解析、病灶/器官查找等辅助函数（从 socket_handlers 精简移植）。

### routes.py（替代 api_routes.py）
- REST：`/api/status`、`/api/health`、`/api/patients`（列出患者）、`/api/scan-directory`、`/api/server-ip`（从 server.js 迁入，供二维码）。
- **删除**死代码：`ORGAN_CONFIGS`、`BASE_DATA_DIR` 硬编码、`/set_organ_file`、`/start_visualization`（旧版器官可视化入口）、`/list_files`（指向 E:\ 的路径遍历）。

### 前端
- `patient.html`：删除整段内联 `<script>`（重复的下拉框渲染逻辑，与 viewer.js 冲突）与内联 `<style>`；样式移入 `css/view.css`；`<script>` 仅保留本地 `socket.io.min.js` + `js/viewer.js`；删除 `vtk.js`、CDN socket.io 引用。
- `index.html`：删除无用的 `vtk.js` 引用。
- `js/viewer.js`：保留工作逻辑（WebSocket 连接、帧显示、旋转/缩放/惯性、CT 视图、器官控制、透明度状态），删除死代码与明显重复函数。
- `js/main.js`：基本保留（控制台逻辑），删除 `SessionManager` 前端冗余（若与后端无交互）。
- 本地化 socket.io 客户端：下载 `socket.io.min.js` 到 `js/lib/`。

---

## 三、依赖精简（requirements.txt）

只保留实际使用项：
```
Flask
Flask-SocketIO
numpy
vtk
opencv-python
nibabel
pydicom        # 仅 DICOM 目录加载需要（可选）
```
**移除**：eventlet/greenlet、Flask-Cors（同源无需）、python-socketio/engineio（flask-socketio 自带）、trame 全家桶、pyvista、celery、redis、matplotlib、SimpleITK、requests、pyyaml、python-dotenv、APScheduler、Pillow、typing-extensions。

---

## 四、删除清单（已确认全部四类）

- **诊断/测试**：check_emits.py、diagnose_socketio.py、test_ct_view.py、test_session_manager.py
- **废弃/重复后端**：medical_visualization_service.py、vtkUtils.py、class_map_clean.py、classmap(1).txt、ErrorObserver.py、NiiObject.py、NiiLabel.py、color_config.py、headless_visualizer.py、visualization_server.py、api_routes.py、socket_handlers.py、config.py（旧，重建）、main.py（旧，重建为 app.py）
- **旧原型/重复资源**：main.html、data/js/lib（重复目录）、js/lib/vtk.js（未用）、log.txt、__pycache__、`~$安装说明.docx`、0c5005708f077e0bdd94cfc5275acd23.png、bc6b3c9c6e1d084f833c85a829d3fad9.txt
- **本地调试工具**：local_vtk_viewer.py、vtp_view.py
- **前端构建链（因选单进程）**：package.json、package-lock.json、webpack.config.js、server.js、node_modules/

**保留不动**：`patients/`、`data/lung/`、`data/*.zip` 等患者数据；`qrcode_background.png`、`css/`、`js/lib/qrcode.min.js`；`nginx.conf`（生产反向代理配置）、`README.md`（更新）、`INSTALLATION.md` 等文档。

---

## 五、实施步骤

1. 新建后端模块：`config.py` → `class_map.py` → `ct_processor.py` → `visualizer.py` → `session_manager.py` → `routes.py` → `events.py` → `app.py`。
2. 前端：改写 `patient.html`（去内联 JS/CSS）、`css/view.css`、`js/viewer.js` 清理；本地化 socket.io 客户端。
3. 删除清单中所有文件/目录。
4. 精简 `requirements.txt`，更新 `README.md` 项目结构与启动方式。
5. 验证：对每个 `.py` 执行 `python -m py_compile`（无需依赖即可校验语法），并对纯 Python 模块（class_map/config）做 import 冒烟测试；完整运行需安装精简后的依赖，会在完成后给出启动说明与验证命令。

---

## 六、验证方式
- `python -m py_compile` 逐文件语法校验。
- 说明 `pip install -r requirements.txt` 后 `python app.py` 启动、`http://localhost:5000` 访问的验证步骤（因当前环境未装 flask/vtk，无法完整运行，会明确告知）。

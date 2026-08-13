"""
集中配置模块。

所有可调参数集中在此，避免散落各处或硬编码绝对路径。
"""

import os

# 项目根目录（本文件所在目录）
PROJECT_ROOT = os.path.dirname(os.path.abspath(__file__))

# 患者数据目录（优先使用项目内的 patients/，其次 data/）
PATIENTS_DIR = os.path.join(PROJECT_ROOT, "patients")

# 服务监听地址与端口（生产环境由 Nginx 反向代理，见 nginx.conf）
HOST = "0.0.0.0"
PORT = 5000

# 患者文件夹中 VTP 缓存目录的候选名称（按优先级）
VTP_CACHE_NAMES = [
    "total_final_vtp_cache",
    "final_vtp_cache",
    "mask_vtp_cache",
    "vtp_cache",
]

# CT 数据文件的候选名称（按优先级）
CT_FILE_NAMES = [
    "CT.nii.gz",
    "ct.nii.gz",
    "CT.nii",
    "ct.nii",
    "total.nii.gz",
    "total.nii",
    "DICOM_0000.nii.gz",
]

# 任务列表（与 class_map.TASK_LABEL_MAPS 对应）
TASKS = ["total", "liver", "kidney", "lung", "brain"]

# 渲染参数
RENDER_WIDTH = 800
RENDER_HEIGHT = 800

# 帧流控制（秒）
INTERACTIVE_FRAME_INTERVAL = 0.05   # 交互时约 20 fps
IDLE_FRAME_INTERVAL = 1.0           # 空闲时约 1 fps

# 透明度三态：隐藏 / 半透明 / 完全不透明
OPACITY_STATES = [0.0, 0.5, 1.0]

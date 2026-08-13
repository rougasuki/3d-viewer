"""
REST API 蓝图。

提供状态/健康检查、患者列表、目录扫描与服务地址查询。
"""

import os
import time

from flask import Blueprint, current_app, jsonify, request

import config

api_bp = Blueprint("api", __name__)

# 患者数据支持的扩展名（用于识别有效患者文件夹）
_PATIENT_MARKERS = (".nii", ".nii.gz", ".vtp", "info.json")


def _session_manager():
    return current_app.extensions.get("session_manager")


def _safe_join(base, rel):
    """将相对路径安全地解析到 base 目录内，越界返回 None。"""
    target = os.path.normpath(os.path.join(base, rel))
    if not target.startswith(os.path.normpath(base)):
        return None
    return target


# ----------------------------------------------------------------------
# 状态与健康
# ----------------------------------------------------------------------
@api_bp.route("/status")
def status():
    manager = _session_manager()
    stats = manager.get_stats() if manager else {}
    return jsonify({
        "status": "ok",
        "time": time.time(),
        "patients_dir": config.PATIENTS_DIR,
        **stats,
    })


@api_bp.route("/health")
def health():
    manager = _session_manager()
    return jsonify({
        "status": "healthy",
        "sessions": manager.get_stats() if manager else {},
    })


@api_bp.route("/stats")
def stats():
    manager = _session_manager()
    return jsonify(manager.get_stats() if manager else {})


# ----------------------------------------------------------------------
# 患者与目录
# ----------------------------------------------------------------------
@api_bp.route("/patients")
def list_patients():
    """列出患者数据目录下的所有子文件夹。"""
    patients = []
    if os.path.isdir(config.PATIENTS_DIR):
        for name in sorted(os.listdir(config.PATIENTS_DIR)):
            full = os.path.join(config.PATIENTS_DIR, name)
            if os.path.isdir(full) and not name.startswith("."):
                patients.append({"name": name, "path": f"patients/{name}"})
    return jsonify({"patients": patients, "total": len(patients)})


@api_bp.route("/scan-directory")
def scan_directory():
    """扫描目录下的子文件夹（用于主控制台）。"""
    rel = request.args.get("path", "").strip("/")
    base = config.PROJECT_ROOT
    target = _safe_join(base, rel)
    if target is None or not os.path.isdir(target):
        return jsonify({"error": "无法读取目录"}), 400

    folders = []
    try:
        for name in sorted(os.listdir(target)):
            full = os.path.join(target, name)
            if os.path.isdir(full) and not name.startswith("."):
                folders.append({"name": name, "path": os.path.join(rel, name).replace("\\", "/")})
    except OSError as exc:
        return jsonify({"error": str(exc)}), 500
    return jsonify({"folders": folders})


@api_bp.route("/server-ip")
def server_ip():
    """返回当前服务的访问地址（用于生成二维码）。"""
    host = request.host
    if ":" in host:
        ip, port = host.rsplit(":", 1)
    else:
        ip, port = host, ""
    return jsonify({"ip": ip, "port": port})

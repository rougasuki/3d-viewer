"""
Socket.IO 事件处理。

每个连接（request.sid）对应一个会话，所有事件按连接隔离。
VTK 渲染操作统一通过 Session 提交到专属渲染线程执行。
"""

import base64
import os

from flask import request
from flask_socketio import emit


def register_events(socketio, session_manager):
    """注册所有 Socket.IO 事件处理器。"""

    @socketio.on("connect")
    def handle_connect():
        sid = request.sid
        emit("connection_status", {"status": "connected", "session_id": sid, "sid": sid})
        emit("session_info", {"session_id": sid, "status": "connected", "client_count": 1})

    @socketio.on("disconnect")
    def handle_disconnect():
        session_manager.destroy(request.sid)

    # ------------------------------------------------------------------
    # 患者加载
    # ------------------------------------------------------------------
    @socketio.on("load_patient")
    def handle_load_patient(data=None):
        data = data or {}
        sid = request.sid
        session = session_manager.get_or_create(sid)

        patient_path = data.get("patient_path", "")
        task_name = data.get("task_name", "total")

        if not patient_path:
            emit("patient_loaded", {"success": False, "error": "未提供患者路径",
                                    "session_id": sid})
            return

        from visualizer import Visualizer
        resolved = Visualizer._resolve_patient_path(patient_path)
        if not os.path.isdir(resolved):
            emit("patient_loaded", {"success": False, "error": f"患者文件夹不存在: {resolved}",
                                    "session_id": sid})
            return

        try:
            session.load_patient(resolved, task_name)
            emit("patient_loaded", {"success": True, "session_id": sid})
        except Exception as exc:
            import traceback
            traceback.print_exc()
            emit("patient_loaded", {"success": False, "error": str(exc), "session_id": sid})

    @socketio.on("get_patient_info")
    def handle_get_patient_info(data=None):
        session = session_manager.get(request.sid)
        emit("patient_info", session.patient_info if session else _default_patient_info())

    @socketio.on("get_labels")
    def handle_get_labels(data=None):
        session = session_manager.get(request.sid)
        emit("labels", {"labels": session.labels_info if session else []})

    # ------------------------------------------------------------------
    # 流式传输
    # ------------------------------------------------------------------
    @socketio.on("start_streaming")
    def handle_start_streaming(data=None):
        session = session_manager.get(request.sid)
        if not session or not session.visualizer:
            emit("streaming_status", {"status": "error", "message": "可视化器未初始化",
                                      "session_id": request.sid})
            return
        session.start_streaming()
        emit("streaming_status", {"status": "started", "session_id": request.sid})

    @socketio.on("stop_streaming")
    def handle_stop_streaming(data=None):
        session = session_manager.get(request.sid)
        if session:
            session.stop_streaming()
        emit("streaming_status", {"status": "stopped", "session_id": request.sid})

    @socketio.on("set_render_size")
    def handle_set_render_size(data=None):
        data = data or {}
        session = session_manager.get(request.sid)
        width = int(data.get("width", 800))
        height = int(data.get("height", 800))
        if session and session.visualizer:
            session.set_render_size(width, height)
            emit("render_size_response", {"success": True, "session_id": request.sid})
        else:
            emit("render_size_response", {"success": True, "delayed": True,
                                          "session_id": request.sid})

    # ------------------------------------------------------------------
    # 控制命令
    # ------------------------------------------------------------------
    @socketio.on("control_command")
    def handle_control_command(data=None):
        data = data or {}
        cmd = data.get("command")
        params = data.get("params", {})
        session = session_manager.get(request.sid)
        ok = session.process_command(cmd, params) if session else False
        emit("command_response", {"status": "ok" if ok else "error", "command": cmd,
                                  "session_id": request.sid})

    # ------------------------------------------------------------------
    # 透明度控制
    # ------------------------------------------------------------------
    @socketio.on("set_label_opacity")
    def handle_set_label_opacity(data=None):
        data = data or {}
        session = session_manager.get(request.sid)
        if not session or not session.visualizer:
            emit("opacity_response", {"success": False, "error": "可视化器未初始化"})
            return
        index = data.get("index")
        if index is None:
            emit("opacity_response", {"success": False, "error": "缺少 index 参数"})
            return
        emit("opacity_response", session.set_organ_opacity(index))

    @socketio.on("toggle_label_opacity_by_id")
    def handle_toggle_label_opacity_by_id(data=None):
        data = data or {}
        session = session_manager.get(request.sid)
        if not session or not session.visualizer:
            emit("opacity_response", {"success": False, "error": "可视化器未初始化"})
            return

        organ_id = _to_int(data.get("organ_id"))
        organ_name = data.get("organ_name", "")

        index = session.find_label(organ_id=organ_id, organ_name=organ_name)
        if index is None:
            emit("opacity_response", {"success": False,
                                      "error": f"未找到 organ_id={organ_id} 对应的标签"})
            return
        emit("opacity_response", session.set_organ_opacity(index))

    @socketio.on("show_all_labels")
    def handle_show_all_labels(data=None):
        session = session_manager.get(request.sid)
        if not session or not session.visualizer:
            emit("all_labels_response", {"success": False, "error": "可视化器未初始化"})
            return
        session.show_all_labels()
        emit("all_labels_response", {"success": True, "session_id": request.sid})

    @socketio.on("show_organ_labels")
    def handle_show_organ_labels(data=None):
        data = data or {}
        session = session_manager.get(request.sid)
        if not session or not session.visualizer:
            emit("organ_labels_response", {"success": False, "error": "可视化器未初始化"})
            return
        organ_type = data.get("organ_type")
        count = session.show_organ_labels(organ_type)
        emit("organ_labels_response", {"success": True, "organ_type": organ_type,
                                       "count": count, "session_id": request.sid})

    # ------------------------------------------------------------------
    # CT 切片
    # ------------------------------------------------------------------
    @socketio.on("request_ct_slice")
    def handle_request_ct_slice(data=None):
        data = data or {}
        session = session_manager.get(request.sid)
        if not session or not session.visualizer:
            emit("ct_slice", {"error": "可视化器未初始化"}, room=request.sid)
            return

        view_type = data.get("view_type", "coronal")
        slice_index = data.get("slice_index", 0)
        target_size = data.get("target_size") or 512

        png, dims = session.get_ct_slice(view_type, slice_index, target_size)
        if png is None:
            emit("ct_slice", {"error": "CT切片不可用"}, room=request.sid)
            return
        emit("ct_slice", {
            "slice": base64.b64encode(png).decode("utf-8"),
            "view_type": view_type,
            "slice_index": slice_index,
            "max_slices": dims.get(view_type, 0),
            "target_size": target_size,
        }, room=request.sid)


# ----------------------------------------------------------------------
# 辅助函数
# ----------------------------------------------------------------------
def _default_patient_info():
    return {"name": "未知患者", "age": 0, "gender": "未知", "id": "P000",
            "date": "", "diagnosis": "", "notes": ""}


def _to_int(value):
    if value is None:
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        return None

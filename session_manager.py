"""
轻量会话管理。

每个 WebSocket 连接对应一个会话。会话持有独立的可视化器与一个**专属渲染线程**：
VTK 的 OpenGL 上下文不可跨线程使用，因此渲染窗口的创建、控制命令与帧渲染
全部在同一渲染线程内串行执行，事件处理线程仅提交任务并等待结果。
"""

import queue
import threading
import time

import config


class Session:
    """单个连接的可视化会话。"""

    def __init__(self, socket_id, socketio):
        self.socket_id = socket_id
        self.socketio = socketio

        self.visualizer = None
        self.patient_info = {}
        self.labels_info = []

        self.streaming = False
        self.needs_render = True
        self.frame_count = 0
        self.command_count = 0
        self.created_at = time.time()

        self._last_sent = 0.0
        self._stop_event = threading.Event()
        self._queue = queue.Queue()
        self._thread = threading.Thread(target=self._render_loop, daemon=True)
        self._thread.start()

    # ------------------------------------------------------------------
    # 事件发送
    # ------------------------------------------------------------------
    def emit(self, event, data):
        self.socketio.emit(event, data, room=self.socket_id)

    def emit_progress(self, status, message):
        self.emit("init_progress", {"status": status, "message": message})

    # ------------------------------------------------------------------
    # 渲染线程
    # ------------------------------------------------------------------
    def _submit(self, task, *args, timeout=None):
        """向渲染线程提交任务并阻塞等待结果。"""
        result = {"done": threading.Event(), "value": None, "error": None}
        self._queue.put((task, args, result))
        result["done"].wait(timeout)
        return result

    def _render_loop(self):
        """渲染线程主循环：处理命令 + 流式渲染。"""
        while not self._stop_event.is_set():
            # 1) 处理队列中的命令
            try:
                while True:
                    task, args, result = self._queue.get_nowait()
                    try:
                        result["value"] = getattr(self, task)(*args)
                    except Exception as exc:
                        result["error"] = exc
                    result["done"].set()
            except queue.Empty:
                pass

            # 2) 流式渲染
            if self.streaming and self.visualizer:
                self._render_and_emit_frame()

            time.sleep(0.005)

    def _render_and_emit_frame(self):
        now = time.time()
        interval = (config.INTERACTIVE_FRAME_INTERVAL if self.needs_render
                    else config.IDLE_FRAME_INTERVAL)
        self.needs_render = False
        if now - self._last_sent < interval:
            return
        frame = self.visualizer.get_render_image()
        if frame:
            self.socketio.emit("video_frame", {"frame": frame}, room=self.socket_id)
            self._last_sent = time.time()
            self.frame_count += 1

    # ------------------------------------------------------------------
    # 渲染线程内的实际操作（仅在渲染线程中调用）
    # ------------------------------------------------------------------
    def _load_op(self, patient_folder, task_name):
        self.emit_progress("loading", "正在加载患者数据...")
        if self.visualizer:
            self.visualizer.cleanup()
            self.visualizer = None

        from visualizer import Visualizer
        self.visualizer = Visualizer(patient_folder, task_name)
        self.patient_info = self.visualizer.get_patient_info()
        self.patient_info["current_task"] = self.visualizer.task_name
        self.labels_info = self.visualizer.labels_info
        self.emit_progress("completed", "初始化完成")
        return {"patient_info": self.patient_info, "labels_info": self.labels_info}

    def _command_op(self, cmd, params):
        v = self.visualizer
        if not v:
            return False
        if cmd == "set_view":
            handlers = {"axial": v.set_axial_view, "coronal": v.set_coronal_view,
                        "sagittal": v.set_sagittal_view}
            return handlers.get(params.get("view_type"), lambda: False)()
        if cmd in ("rotate", "rotate_delta", "apply_rotate"):
            v.apply_rotate(float(params.get("azimuth", params.get("angle", 0))),
                           float(params.get("elevation", 0)))
            return True
        if cmd == "zoom":
            v.apply_zoom(float(params.get("factor", 1.0)))
            return True
        if cmd in ("reset", "reset_view"):
            v.apply_reset()
            return True
        if cmd == "set_global_mask_opacity":
            opacity = float(params.get("opacity", 0.7))
            for lb in v.labels:
                if lb.property.GetOpacity() > 0:
                    lb.property.SetOpacity(opacity)
            v.render_window.Render()
            return True
        return False

    def _opacity_op(self, index):
        v = self.visualizer
        if v is None or not 0 <= index < len(v.labels):
            return {"success": False}
        if not v.set_organ_opacity(index):
            return {"success": False}
        label = v.labels[index]
        state_info = v.label_opacity_states.get(index, {})
        state = state_info.get("current_state", 2)
        states = state_info.get("states", [0.0, 0.5, 1.0])
        opacity = states[state] if state < len(states) else 0.5
        return {"success": True, "index": index, "organ_id": label.organ_id,
                "organ_name": label.name, "state": state, "opacity": opacity}

    def _show_all_op(self):
        self.visualizer.restore_all_labels()
        return True

    def _show_organ_op(self, organ_type):
        return self.visualizer.show_organ_labels(organ_type)

    def _ct_slice_op(self, view_type, slice_index, target_size):
        png = self.visualizer.get_ct_slice(view_type, slice_index, target_size)
        dims = self.visualizer.get_ct_dimensions()
        return {"png": png, "dims": dims}

    def _set_size_op(self, width, height):
        self.visualizer.set_render_size(width, height)
        return True

    def _find_label_op(self, organ_id=None, organ_name=None):
        v = self.visualizer
        if v is None:
            return {"index": None}
        if organ_id is not None:
            for i, lb in enumerate(v.labels):
                if lb.organ_id == organ_id or str(lb.organ_id) == str(organ_id):
                    return {"index": i}
        if organ_name == "病灶":
            for i, lb in enumerate(v.labels):
                if "病灶" in lb.name:
                    return {"index": i}
        if organ_name:
            for i, lb in enumerate(v.labels):
                if lb.name == organ_name:
                    return {"index": i}
        return {"index": None}

    # ------------------------------------------------------------------
    # 公开接口（事件处理线程调用）
    # ------------------------------------------------------------------
    def load_patient(self, patient_folder, task_name="total"):
        result = self._submit("_load_op", patient_folder, task_name)
        if result["error"]:
            raise result["error"]
        info = result["value"]
        self.emit("patient_info", info["patient_info"])
        self.emit("labels", {"labels": info["labels_info"]})

    def start_streaming(self):
        if self.visualizer:
            self.streaming = True
            self.needs_render = True

    def stop_streaming(self):
        self.streaming = False

    def process_command(self, cmd, params):
        self.needs_render = True
        self.command_count += 1
        result = self._submit("_command_op", cmd, params, timeout=10)
        if result["error"]:
            return False
        return bool(result["value"])

    def set_render_size(self, width, height):
        self._submit("_set_size_op", width, height)

    def set_organ_opacity(self, index):
        result = self._submit("_opacity_op", index)
        if result["error"]:
            return {"success": False}
        return result["value"]

    def find_label(self, organ_id=None, organ_name=None):
        result = self._submit("_find_label_op", organ_id, organ_name)
        if result["error"]:
            return None
        return result["value"]["index"]

    def show_all_labels(self):
        self._submit("_show_all_op")

    def show_organ_labels(self, organ_type):
        result = self._submit("_show_organ_op", organ_type)
        if result["error"]:
            return 0
        return result["value"]

    def get_ct_slice(self, view_type, slice_index, target_size):
        result = self._submit("_ct_slice_op", view_type, slice_index, target_size)
        if result["error"]:
            return None, {}
        return result["value"]["png"], result["value"]["dims"]

    def cleanup(self):
        self.streaming = False
        self._stop_event.set()
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=2)
        if self.visualizer:
            self.visualizer.cleanup()
            self.visualizer = None

    def get_stats(self):
        uptime = time.time() - self.created_at
        return {
            "socket_id": self.socket_id,
            "streaming": self.streaming,
            "frame_count": self.frame_count,
            "command_count": self.command_count,
            "uptime": uptime,
            "has_visualizer": self.visualizer is not None,
        }


class SessionManager:
    """管理所有连接会话（socket_id -> Session）。"""

    def __init__(self, socketio):
        self.socketio = socketio
        self.sessions = {}
        self._lock = threading.RLock()

    def get(self, socket_id):
        with self._lock:
            return self.sessions.get(socket_id)

    def get_or_create(self, socket_id):
        with self._lock:
            if socket_id not in self.sessions:
                self.sessions[socket_id] = Session(socket_id, self.socketio)
            return self.sessions[socket_id]

    def destroy(self, socket_id):
        with self._lock:
            session = self.sessions.pop(socket_id, None)
        if session:
            session.cleanup()

    def get_stats(self):
        return {
            "sessions": len(self.sessions),
            "streaming": sum(1 for s in self.sessions.values() if s.streaming),
            "with_visualizer": sum(1 for s in self.sessions.values() if s.visualizer),
            "total_frames": sum(s.frame_count for s in self.sessions.values()),
        }

    def cleanup_all(self):
        with self._lock:
            sessions = list(self.sessions.values())
            self.sessions.clear()
        for session in sessions:
            session.cleanup()

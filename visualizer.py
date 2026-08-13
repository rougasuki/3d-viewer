"""
无头 VTK 渲染器。

负责加载患者数据（CT + VTP 缓存）并进行离屏渲染，输出 PNG 帧与 CT 切片。

患者文件夹结构：
    Patient/
    ├── CT.nii.gz（或 DICOM_*.nii.gz 等）
    ├── info.json（可选）
    └── total_final_vtp_cache/（或其它 VTP 缓存目录）
        └── <label_id>.vtp
"""

import glob
import json
import os
import re
import traceback
import base64
from dataclasses import dataclass, field

import numpy as np

import config
import class_map


@dataclass
class Label:
    """单个器官标签的 VTK 渲染对象。"""
    name: str
    color: list
    opacity: float
    organ_id: int
    actor: object = None
    property: object = None


class Visualizer:
    """无头 3D 可视化器。"""

    def __init__(self, patient_folder, task_name="total"):
        self.patient_folder = self._resolve_patient_path(patient_folder)
        self.task_name = task_name
        self._frontend_width = 1200
        self._frontend_height = 1200

        self.ct_processor = None
        self.ct_slice_indices = {"axial": 0, "coronal": 0, "sagittal": 0}
        self.ct_loaded = False
        self.isct = "CT"

        self.labels = []             # list[Label]
        self.labels_info = []
        self.label_opacity_states = {}
        self.patient_info = {}

        self._init_renderer()
        self._load_patient_data()
        self._collect_labels_info()
        self.set_axial_view()

    # ==================================================================
    # 路径解析
    # ==================================================================
    @staticmethod
    def _resolve_patient_path(patient_folder):
        """将患者文件夹路径解析为绝对路径。"""
        path = patient_folder
        if path.startswith("viewer_"):
            path = path[len("viewer_"):]
        path = path.replace("\\", "/")

        if os.path.isabs(path):
            return os.path.normpath(path)

        candidates = [
            os.path.join(config.PROJECT_ROOT, path),
            os.path.join(config.PATIENTS_DIR, path),
        ]
        for prefix in ("patients/",):
            if path.startswith(prefix):
                candidates.insert(0, os.path.join(config.PROJECT_ROOT, path[len(prefix):]))
        for cand in candidates:
            if os.path.isdir(cand):
                return os.path.normpath(cand)
        return os.path.normpath(candidates[0])

    def _get_ct_file(self):
        root = self.patient_folder
        for name in config.CT_FILE_NAMES:
            cand = os.path.join(root, name)
            if os.path.exists(cand):
                return cand
        dicom = sorted(glob.glob(os.path.join(root, "DICOM_*.nii.gz")) +
                       glob.glob(os.path.join(root, "DICOM_*.nii")))
        return dicom[0] if dicom else None

    def _get_vtp_folder(self):
        root = self.patient_folder
        folder_name = os.path.basename(root)
        names = list(config.VTP_CACHE_NAMES) + [
            f"{folder_name}_vtp_cache",
            f"{folder_name}_mask_vtp_cache",
            f"{folder_name}_final_vtp_cache",
        ]
        for name in names:
            cand = os.path.join(root, name)
            if os.path.isdir(cand) and any(f.endswith(".vtp") for f in os.listdir(cand)):
                return cand
        return None

    # ==================================================================
    # 渲染器初始化
    # ==================================================================
    def _init_renderer(self):
        import vtk
        self.vtk = vtk
        self.renderer = vtk.vtkRenderer()
        self.renderer.SetBackground(0.0, 0.0, 0.0)
        self.renderer.SetBackgroundAlpha(0.0)
        self.renderer.UseDepthPeelingOn()
        self.renderer.SetMaximumNumberOfPeels(100)

        self.render_window = vtk.vtkRenderWindow()
        self.render_window.AddRenderer(self.renderer)
        self.render_window.SetSize(config.RENDER_WIDTH, config.RENDER_HEIGHT)
        self.render_window.SetAlphaBitPlanes(1)
        self.render_window.SetMultiSamples(8)
        self.render_window.SetNumberOfLayers(2)
        self.render_window.SetOffScreenRendering(1)

    # ==================================================================
    # 患者数据加载
    # ==================================================================
    def _load_patient_data(self):
        root = self.patient_folder
        ct_file = self._get_ct_file()
        if not ct_file:
            raise FileNotFoundError(f"未找到 CT 文件: {root}")
        vtp_folder = self._get_vtp_folder()
        if not vtp_folder:
            raise FileNotFoundError(f"未找到 VTP 缓存文件夹: {root}")

        self._load_patient_info(ct_file)

        from ct_processor import CTProcessor
        self.ct_processor = CTProcessor()
        if self.ct_processor.load_data(ct_file, ct_file, self.task_name):
            self.ct_loaded = True
            self.isct = self.ct_processor.isct
            dims = self.ct_processor.get_dimensions()
            for view, dim in dims.items():
                if dim > 0:
                    self.ct_slice_indices[view] = dim // 2
            self._load_mask_for_ct(ct_file)

        self._load_vtp(vtp_folder)

    def _load_patient_info(self, ct_file):
        info_file = os.path.join(self.patient_folder, "info.json")
        if os.path.exists(info_file):
            try:
                with open(info_file, "r", encoding="utf-8") as fh:
                    self.patient_info = json.load(fh)
                diagnosis = self.patient_info.get("diagnosis", "")
                if diagnosis in class_map.TASK_LABEL_MAPS:
                    self.task_name = diagnosis
                return
            except Exception:
                pass

        self.patient_info = self._create_info_from_nifti(ct_file) or {
            "name": "未知患者", "age": 0, "gender": "未知",
            "id": "P000", "date": "", "diagnosis": "", "notes": "",
        }
        diagnosis = self.patient_info.get("diagnosis", "")
        if diagnosis in class_map.TASK_LABEL_MAPS:
            self.task_name = diagnosis
        try:
            with open(info_file, "w", encoding="utf-8") as fh:
                json.dump(self.patient_info, fh, ensure_ascii=False, indent=2)
        except Exception:
            pass

    def _create_info_from_nifti(self, nii_file):
        try:
            import nibabel as nib
            img = nib.load(nii_file)
            header = img.header
            info = {
                "name": "未知患者", "age": 0, "gender": "未知",
                "id": "P000", "date": "", "diagnosis": "", "notes": "",
            }
            descrip = str(getattr(header, "descrip", ""))
            date_match = re.search(r"(\d{4}-\d{2}-\d{2})", descrip)
            if date_match:
                info["date"] = date_match.group(1)
                info["notes"] = f"从NIfTI描述字段提取: {descrip}"

            folder_name = os.path.basename(self.patient_folder)
            id_match = re.search(r"(P\d{3}|PAT\d+|patient\d+)", folder_name, re.IGNORECASE)
            if id_match:
                info["id"] = id_match.group(1).upper()
            info["name"] = f"患者{info['id']}"
            info["diagnosis"] = self._determine_diagnosis()
            return info
        except Exception:
            return None

    def _determine_diagnosis(self):
        vtp_folder = self._get_vtp_folder()
        if not vtp_folder:
            return ""
        ids = set()
        for f in os.listdir(vtp_folder):
            if f.endswith(".vtp"):
                try:
                    ids.add(int(f[:-4]))
                except ValueError:
                    pass
        counts = {}
        for task, task_map in class_map.TASK_LABEL_MAPS.items():
            if task == "total":
                continue
            counts[task] = len(ids & set(task_map.keys()))
        return max(counts, key=counts.get) if counts and max(counts.values()) > 0 else ""

    def _load_mask_for_ct(self, ct_file):
        try:
            import nibabel as nib
            self.ct_processor.mask_slices_data = nib.load(ct_file).get_fdata().astype(np.uint16)
        except Exception:
            pass

    # ==================================================================
    # VTP 加载
    # ==================================================================
    def _load_vtp(self, vtp_folder):
        vtk = self.vtk
        self.renderer.RemoveAllViewProps()
        self.labels = []

        label_map = class_map.get_task_label_map(self.task_name)
        files = []
        for f in os.listdir(vtp_folder):
            if f.endswith(".vtp"):
                try:
                    files.append((int(f[:-4]), f))
                except ValueError:
                    continue
        files.sort(key=lambda x: x[0])

        for idx, (label_value, filename) in enumerate(files):
            name = class_map.get_label_name(label_value, self.task_name)
            opacity = class_map.get_organ_opacity(name, self.task_name)
            if opacity <= 0:
                continue
            self._load_single_vtp(os.path.join(vtp_folder, filename),
                                  name, label_value, opacity)

        if self.task_name == "kidney":
            self._scale_kidney_segments(1.15)

        self.renderer.ResetCamera()
        self.set_axial_view()

    def _load_single_vtp(self, path, name, label_value, opacity):
        vtk = self.vtk
        reader = vtk.vtkXMLPolyDataReader()
        reader.SetFileName(path)
        reader.Update()
        poly = reader.GetOutput()
        if poly is None or poly.GetNumberOfPoints() == 0:
            return

        mapper = vtk.vtkPolyDataMapper()
        mapper.SetInputConnection(reader.GetOutputPort())
        mapper.ScalarVisibilityOff()

        actor = vtk.vtkActor()
        actor.SetMapper(mapper)

        prop = actor.GetProperty()
        color = class_map.get_color(label_value)
        prop.SetColor(color[2], color[1], color[0])  # RGB -> VTK 的 BGR 顺序
        prop.SetOpacity(opacity)
        prop.SetLighting(True)
        prop.SetAmbient(0.6)
        prop.SetDiffuse(0.9)
        prop.SetSpecular(0.6)
        prop.SetSpecularPower(50)
        prop.SetInterpolationToPhong()
        prop.BackfaceCullingOff()
        prop.EdgeVisibilityOff()

        self.labels.append(Label(name, color, opacity, label_value, actor, prop))
        self.renderer.AddActor(actor)

    def _scale_kidney_segments(self, factor=1.15):
        kidney = {"右肾上段", "右肾上前段", "右肾下前段", "右肾下段", "右肾后段",
                  "左肾上段", "左肾上前段", "左肾下前段", "左肾下段", "左肾后段"}
        for label in self.labels:
            if label.name in kidney and label.actor:
                b = label.actor.GetBounds()
                center = [(b[i] + b[i + 1]) * 0.5 for i in (0, 2, 4)]
                label.actor.SetOrigin(*center)
                label.actor.SetScale(factor, factor, factor)
        self.render_window.Render()

    # ==================================================================
    # 标签信息与透明度
    # ==================================================================
    def _collect_labels_info(self):
        self.labels_info = self._do_collect_labels()
        self.label_opacity_states = self._init_opacity_states()

    def _do_collect_labels(self):
        visible = class_map.TASK_VISIBLE_ORGANS.get(self.task_name, set())
        brain = class_map.TASK_BRAIN_ORGANS.get(self.task_name, set())
        display = visible | brain

        lesion_indices = [i for i, lb in enumerate(self.labels) if "病灶" in lb.name]
        created = {}
        result = []

        for i, label in enumerate(self.labels):
            is_lesion = "病灶" in label.name
            if not is_lesion and label.name not in display:
                continue
            display_name = "病灶" if is_lesion else label.name
            if display_name in created:
                created[display_name]["related_indices"].append(i)
                continue

            info = {
                "index": i,
                "name": display_name,
                "organ_id": label.organ_id,
                "default_opacity": class_map.get_organ_opacity(label.name, self.task_name),
                "related_indices": [i],
                "is_lesion": is_lesion,
                "lesion_indices": lesion_indices if is_lesion else [],
            }
            created[display_name] = info
            result.append(info)
        return result

    def _init_opacity_states(self):
        lesion_indices = []
        for info in self.labels_info:
            if info["is_lesion"]:
                lesion_indices = info["lesion_indices"]
                break

        states = {}
        for info in self.labels_info:
            idx = info["index"]
            related = lesion_indices if info["is_lesion"] else [idx]
            states[idx] = {
                "current_state": 2,
                "default_opacity": 0.5,
                "states": list(config.OPACITY_STATES),
                "related_indices": related,
                "is_lesion": info["is_lesion"],
            }
        return states

    def set_organ_opacity(self, label_index, click_count=None):
        """三级透明度切换（1 -> 0.5 -> 0 -> 1）。"""
        try:
            if not 0 <= label_index < len(self.labels):
                return False
            label = self.labels[label_index]
            is_lesion = "病灶" in label.name

            if label_index not in self.label_opacity_states:
                related = (self._lesion_indices() if is_lesion else [label_index])
                self.label_opacity_states[label_index] = {
                    "current_state": 2,
                    "default_opacity": 0.5,
                    "states": list(config.OPACITY_STATES),
                    "related_indices": related,
                    "is_lesion": is_lesion,
                }

            state = self.label_opacity_states[label_index]
            cycle = [2, 1, 0]
            cur = state["current_state"]
            new_state = cycle[(cycle.index(cur) + 1) % 3] if cur in cycle else 2
            state["current_state"] = new_state
            opacity = state["states"][new_state]

            for idx in state["related_indices"]:
                if 0 <= idx < len(self.labels):
                    lb = self.labels[idx]
                    lb.property.SetOpacity(opacity)
                    lb.actor.SetVisibility(1 if opacity > 0 else 0)
            self.render_window.Render()
            return True
        except Exception as exc:
            print(f"[Visualizer] 设置透明度失败: {exc}")
            return False

    def _lesion_indices(self):
        for info in self.labels_info:
            if info["is_lesion"]:
                return info["lesion_indices"]
        return []

    def toggle_label(self, label_index, checked):
        try:
            if 0 <= label_index < len(self.labels):
                lb = self.labels[label_index]
                lb.actor.SetVisibility(1 if checked else 0)
                lb.property.SetOpacity(1.0 if checked else 0.0)
                self.render_window.Render()
                return True
            return False
        except Exception:
            return False

    def restore_all_labels(self):
        for info in self.labels_info:
            idx = info["index"]
            lb = self.labels[idx]
            lb.property.SetOpacity(max(info["default_opacity"], 0.5) if info["default_opacity"] > 0 else 0.5)
            lb.actor.SetVisibility(1)
        self.renderer.ResetCamera()
        self.set_coronal_view()
        self._adjust_clipping_range()

    def show_organ_labels(self, organ_type):
        ids = set(class_map.get_task_label_map(organ_type).keys())
        shown = 0
        for lb in self.labels:
            matched = lb.organ_id in ids
            lb.property.SetOpacity(1.0 if matched else 0.0)
            lb.actor.SetVisibility(1 if matched else 0)
            if matched:
                shown += 1
        self.renderer.ResetCamera()
        self.set_coronal_view()
        self._adjust_clipping_range()
        return shown

    # ==================================================================
    # 视图控制
    # ==================================================================
    def set_axial_view(self):
        self._set_view_position("axial", zoom=0.6)

    def set_coronal_view(self):
        self._set_view_position("coronal", zoom=0.6)

    def set_sagittal_view(self):
        self._set_view_position("sagittal", zoom=0.6)

    def _set_view_position(self, axis, zoom=1.0):
        self.renderer.ResetCamera()
        cam = self.renderer.GetActiveCamera()
        fp = cam.GetFocalPoint()
        p = cam.GetPosition()
        dist = np.sqrt((p[0] - fp[0]) ** 2 + (p[1] - fp[1]) ** 2 + (p[2] - fp[2]) ** 2)
        dist = max(dist - 0.2, 0.1)

        offsets = {"axial": (0, 0, 1), "coronal": (0, 1, 0), "sagittal": (1, 0, 0)}
        dx, dy, dz = offsets[axis]
        cam.SetPosition(fp[0] + dx * dist, fp[1] + dy * dist, fp[2] + dz * dist)
        cam.SetViewUp(0.0, 1.0, 0.0 if axis == "axial" else -1.0)
        cam.Zoom(zoom)
        self._adjust_clipping_range()
        self.render_window.Render()

    def apply_rotate(self, azimuth, elevation):
        cam = self.renderer.GetActiveCamera()
        if not cam:
            return
        fp = cam.GetFocalPoint()
        pos = np.array(cam.GetPosition())
        view_dir = pos - np.array(fp)
        dist = np.linalg.norm(view_dir)
        if dist < 1e-6:
            return
        view_dir /= dist

        view_up = np.array(cam.GetViewUp())
        if np.linalg.norm(view_up) < 1e-6:
            view_up = np.array([0.0, 0.0, -1.0])
        right = np.cross(view_dir, view_up)
        rn = np.linalg.norm(right)
        right = right / rn if rn > 1e-6 else np.array([1.0, 0.0, 0.0])
        view_up = np.cross(right, view_dir)
        view_up /= np.linalg.norm(view_up)

        az = np.radians(-azimuth)
        el = np.radians(-elevation)
        if abs(az) > 1e-6:
            view_dir = self._rodrigues(view_dir, view_up, az)
        if abs(el) > 1e-6:
            view_dir = self._rodrigues(view_dir, right, el)

        new_pos = np.array(fp) + view_dir * dist
        cam.SetPosition(*new_pos)
        cam.SetViewUp(*view_up)
        self.render_window.Render()

    @staticmethod
    def _rodrigues(v, axis, angle):
        c, s = np.cos(angle), np.sin(angle)
        return v * c + np.cross(axis, v) * s + axis * np.dot(axis, v) * (1 - c)

    def apply_zoom(self, factor):
        cam = self.renderer.GetActiveCamera()
        if cam:
            cam.Zoom(factor)
            self.render_window.Render()

    def apply_reset(self):
        self.set_axial_view()

    # ==================================================================
    # 裁剪平面
    # ==================================================================
    def _adjust_clipping_range(self):
        try:
            cam = self.renderer.GetActiveCamera()
            if not cam:
                return
            fp, p = cam.GetFocalPoint(), cam.GetPosition()
            dist = np.sqrt((p[0] - fp[0]) ** 2 + (p[1] - fp[1]) ** 2 + (p[2] - fp[2]) ** 2)
            if dist <= 0:
                return
            bounds = self._all_bounds()
            if bounds:
                size = max(bounds[1] - bounds[0], bounds[3] - bounds[2], bounds[5] - bounds[4])
                near = max(dist * 0.001, size * 0.001, 0.01)
                far = max(dist * 20.0 + size * 5.0, near + 1.0)
                cam.SetClippingRange(near, far)
            else:
                cam.SetClippingRange(max(dist * 0.01, 0.1), dist * 10.0)
        except Exception:
            pass

    def _all_bounds(self):
        bounds = [float("inf"), -float("inf")] * 3
        valid = False
        for lb in self.labels:
            if lb.property.GetOpacity() <= 0:
                continue
            b = lb.actor.GetBounds()
            if b and b[1] >= b[0]:
                bounds = [min(bounds[0], b[0]), max(bounds[1], b[1]),
                          min(bounds[2], b[2]), max(bounds[3], b[3]),
                          min(bounds[4], b[4]), max(bounds[5], b[5])]
                valid = True
        return bounds if valid else None

    # ==================================================================
    # 渲染输出
    # ==================================================================
    def set_render_size(self, width, height):
        self._frontend_width = max(100, width)
        self._frontend_height = max(100, height)
        self.render_window.SetSize(self._frontend_width, self._frontend_height)
        self.render_window.Render()

    def update_frontend_size(self, width, height):
        self._frontend_width = max(100, width)
        self._frontend_height = max(100, height)

    def get_render_image(self):
        """返回当前 3D 渲染结果的 base64 PNG。"""
        try:
            import cv2
            vtk = self.vtk
            w, h = self._frontend_width, self._frontend_height
            size = self.render_window.GetSize()
            if size[0] != w or size[1] != h:
                self.render_window.SetSize(w, h)
            self.render_window.Render()

            w2i = vtk.vtkWindowToImageFilter()
            w2i.SetInput(self.render_window)
            w2i.SetScale(2)
            w2i.SetInputBufferTypeToRGBA()
            w2i.ReadFrontBufferOff()
            w2i.Update()

            from vtkmodules.util.numpy_support import vtk_to_numpy
            image = w2i.GetOutput()
            dims = image.GetDimensions()
            scalars = image.GetPointData().GetScalars()
            comps = scalars.GetNumberOfComponents() if scalars else 4
            arr = vtk_to_numpy(scalars).reshape((dims[1], dims[0], comps))
            arr = np.flipud(arr)

            if comps == 4:
                rgb = arr[:, :, :3]
                alpha = arr[:, :, 3]
                alpha[np.all(rgb <= 10, axis=2)] = 0
                arr = np.dstack([rgb, alpha])
            if arr.dtype != np.uint8:
                arr = arr.astype(np.uint8)

            ok, buf = cv2.imencode(".png", arr)
            return base64.b64encode(buf).decode("utf-8") if ok else None
        except Exception as exc:
            print(f"[Visualizer] 获取渲染图像失败: {exc}")
            traceback.print_exc()
            return None

    # ==================================================================
    # CT 切片
    # ==================================================================
    def get_ct_slice(self, view_type, slice_index=None, target_size=512):
        if not self.ct_loaded:
            return None
        if slice_index is None:
            slice_index = self.ct_slice_indices.get(view_type, 0)
        return self.ct_processor.get_slice(view_type, slice_index, target_size)

    def get_ct_dimensions(self):
        if self.ct_loaded:
            return self.ct_processor.get_dimensions()
        return {"axial": 0, "coronal": 0, "sagittal": 0}

    def get_patient_info(self):
        return dict(self.patient_info)

    # ==================================================================
    # 资源清理
    # ==================================================================
    def cleanup(self):
        try:
            self.renderer.RemoveAllViewProps()
            self.labels = []
            self.ct_processor = None
        except Exception:
            pass

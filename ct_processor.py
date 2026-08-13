"""
CT 数据处理器。

负责加载 CT 体数据（NIfTI 或 DICOM），并输出轴向/冠状/矢状切片 PNG。
"""

import os
import numpy as np
import cv2


class CTProcessor:
    """CT 数据加载与切片。"""

    def __init__(self):
        self.ct_slices_data = None       # CT 体数据 (Y, X, Z)
        self.mask_slices_data = None     # Mask 体数据
        self.ct_affine = None
        self.data_source = None          # 'dicom' 或 'nifti'
        self.isct = "CT"
        self.task_name = "total"

    # ------------------------------------------------------------------
    # 加载
    # ------------------------------------------------------------------
    def load_data(self, brain_file, mask_file=None, task_name="total"):
        """加载 CT 数据（自动识别 NIfTI / DICOM）。"""
        self.task_name = task_name
        try:
            if brain_file.lower().endswith((".nii.gz", ".nii")):
                self._load_nifti(brain_file)
            else:
                self._load_dicom_folder(brain_file)

            if mask_file:
                self._load_nifti_mask(mask_file)
            return True
        except Exception as exc:
            print(f"[CTProcessor] 数据加载失败: {exc}")
            return False

    def _load_nifti(self, path):
        import nibabel as nib
        img = nib.load(path)
        self.ct_slices_data = img.get_fdata().astype(np.float32)
        self.ct_affine = img.affine
        self.data_source = "nifti"
        self.isct = "CT"

    def _load_nifti_mask(self, path):
        import nibabel as nib
        img = nib.load(path)
        self.mask_slices_data = img.get_fdata().astype(np.int32)

    def _load_dicom_folder(self, folder):
        import pydicom
        files = []
        for root, _, names in os.walk(folder):
            for name in names:
                if name.lower().endswith((".dcm", ".ima")):
                    files.append(os.path.join(root, name))
        if not files:
            raise FileNotFoundError(f"未找到 DICOM 文件: {folder}")

        slices = []
        for path in sorted(files):
            ds = pydicom.dcmread(path)
            data = ds.pixel_array.astype(np.float32)
            slope = float(getattr(ds, "RescaleSlope", 1.0) or 1.0)
            intercept = float(getattr(ds, "RescaleIntercept", 0.0) or 0.0)
            slices.append(data * slope + intercept)

        self.ct_slices_data = np.stack(slices, axis=-1)
        self.ct_affine = np.eye(4, dtype=np.float32)
        self.data_source = "dicom"
        self.isct = "CT"

    # ------------------------------------------------------------------
    # 切片
    # ------------------------------------------------------------------
    def get_slice(self, view_type, slice_index, target_size=512):
        """返回指定视图切片的 PNG 字节。"""
        if self.ct_slices_data is None:
            return None

        try:
            i = slice_index
            if view_type == "axial":
                data = self.ct_slices_data[:, :, i]
            elif view_type == "coronal":
                data = self.ct_slices_data[:, i, :]
            elif view_type == "sagittal":
                data = self.ct_slices_data[i, :, :].T
            else:
                return None

            rgb = self._window_and_resize(data, target_size)
            ok, png = cv2.imencode(".png", rgb)
            return png.tobytes() if ok else None
        except Exception as exc:
            print(f"[CTProcessor] 切片生成失败: {exc}")
            return None

    def get_dimensions(self):
        """返回各视图的切片数量。"""
        if self.ct_slices_data is None:
            return {"axial": 0, "coronal": 0, "sagittal": 0}
        shape = self.ct_slices_data.shape
        if len(shape) != 3:
            return {"axial": 0, "coronal": 0, "sagittal": 0}
        return {
            "axial": shape[2],
            "coronal": shape[0],
            "sagittal": shape[1],
        }

    @staticmethod
    def _window_and_resize(data, target_size):
        """窗宽窗位映射并缩放到目标尺寸。"""
        ww, wc = 400.0, 40.0  # 胸部 CT 常用窗宽窗位
        low = wc - ww / 2.0
        clipped = np.clip(data, low, wc + ww / 2.0)
        norm = ((clipped - low) / ww * 255.0).astype(np.uint8)
        if norm.shape != (target_size, target_size):
            norm = cv2.resize(norm, (target_size, target_size),
                              interpolation=cv2.INTER_LINEAR)
        return cv2.cvtColor(norm, cv2.COLOR_GRAY2RGB)

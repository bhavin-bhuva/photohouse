"""
CLIP / NIMA input preprocessing with PIL + numpy only (no torch at runtime).

Reproduces torchvision's Resize(int) -> CenterCrop -> ToTensor -> Normalize on a
PIL image, which is what the ONNX models were exported against
(see utils/model_optimizer.py, the only place torch is still used: at build time).
"""

import numpy as np
from PIL import Image

_CLIP_MEAN = np.array([0.48145466, 0.4578275, 0.40821073], dtype=np.float32)
_CLIP_STD = np.array([0.26862954, 0.26130258, 0.27577711], dtype=np.float32)
_NIMA_MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32)
_NIMA_STD = np.array([0.229, 0.224, 0.225], dtype=np.float32)


def _resize_short_side(img: Image.Image, size: int, resample: int) -> Image.Image:
    # torchvision Resize(int): the short side becomes `size`, the long side
    # int(size * long / short); a no-op when the short side already matches.
    w, h = img.size
    short, long = (w, h) if w <= h else (h, w)
    if short == size:
        return img
    new_short, new_long = size, int(size * long / short)
    new_w, new_h = (new_short, new_long) if w <= h else (new_long, new_short)
    return img.resize((new_w, new_h), resample)


def _center_crop(img: Image.Image, size: int) -> Image.Image:
    # torchvision CenterCrop for images at least `size` on both sides
    # (always true here: the short side was just resized to >= size).
    w, h = img.size
    top = int(round((h - size) / 2.0))
    left = int(round((w - size) / 2.0))
    return img.crop((left, top, left + size, top + size))


def _to_normalized_chw(img: Image.Image, mean: np.ndarray, std: np.ndarray) -> np.ndarray:
    arr = np.asarray(img.convert("RGB"), dtype=np.float32) / 255.0  # HWC
    arr = (arr - mean) / std
    return np.ascontiguousarray(arr.transpose(2, 0, 1))  # CHW float32


def clip_preprocess(img: Image.Image) -> np.ndarray:
    """(3, 224, 224) float32 input for the CLIP ViT-B-32 visual encoder."""
    img = _resize_short_side(img, 224, Image.BICUBIC)
    img = _center_crop(img, 224)
    return _to_normalized_chw(img, _CLIP_MEAN, _CLIP_STD)


def nima_preprocess(img: Image.Image) -> np.ndarray:
    """(3, 224, 224) float32 input for the NIMA MobileNetV2 aesthetic model."""
    img = _resize_short_side(img, 256, Image.BILINEAR)
    img = _center_crop(img, 224)
    return _to_normalized_chw(img, _NIMA_MEAN, _NIMA_STD)

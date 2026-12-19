"""Local, generic clear-person screening for imported object photographs."""

from collections import OrderedDict
from hashlib import sha256
from threading import RLock
from PIL import Image, ImageOps

# A temporary in-process cache stores only an exact-image digest for an image
# that did not trigger the screen. The web pipeline clears it after imports.
_CACHE = OrderedDict()
_LOCK = RLock()
_LIMIT = 128


def clear_guard_cache():
    with _LOCK:
        _CACHE.clear()


def clear_person_detected(source):
    """COCO person class only; never run pose, recognition, or face features."""
    from action_pose import coco_boxes

    image = ImageOps.exif_transpose(source).convert("RGB")
    image.thumbnail((640, 640), Image.Resampling.LANCZOS)
    digest = sha256(str(image.size).encode("ascii") + image.tobytes()).digest()
    with _LOCK:
        if digest in _CACHE:
            _CACHE.move_to_end(digest)
            return False
        # Clear body proposals only. A tiny printed person in an object such as
        # a book cover is not treated as a person subject solely by this rule.
        for box, score in coco_boxes(image, 0, threshold=0.50):
            width = float(box[2] - box[0])
            height = float(box[3] - box[1])
            if score >= 0.50 and width * height >= 0.008 and max(width, height) >= 0.14:
                return True
        _CACHE[digest] = None
        while len(_CACHE) > _LIMIT:
            _CACHE.popitem(last=False)
    return False


def require_object_photos(frames=(), query=None):
    """Reject before computing retrieval embeddings or producing a route."""
    if query is not None and clear_person_detected(query):
        raise ValueError("查询图片检测到清晰人体，请改为已裁剪、仅含待检物件的图片")
    for index, frame in enumerate(frames, 1):
        if clear_person_detected(frame["image"]):
            raise ValueError(f"图库第 {index} 张图片检测到清晰人体，请移除该图或裁剪为仅含物件的图片")

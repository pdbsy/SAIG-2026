"""Verify each upstream file before first inference."""
from functools import lru_cache
from resources import MODEL, verify_model

@lru_cache(maxsize=32)
def checked(name, stat):
    return verify_model("street-notes/files/" + name)

def model_file(name):
    info = (MODEL / "street-notes/files" / name).stat()
    return checked(name, (info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns))

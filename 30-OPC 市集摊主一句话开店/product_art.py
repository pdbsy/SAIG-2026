"""Offline product illustrations. The web process never imports MLX."""
import contextlib
from pathlib import Path
import secrets
import subprocess
import sys
import tempfile
import threading


ROOT = Path(__file__).resolve().parent
MODEL = "Z-Image Turbo 4-bit"
SLOT = threading.Lock()


def runtime():
    # Public checkout and competition workspace have different directory depths.
    roots = [ROOT]
    if ROOT.parent.name == "SAIG-60":
        roots.append(ROOT.parent / "33")
    python = next((p for p in (r / ".image-env/bin/python" for r in roots) if p.is_file()), None)
    if not python:
        return None
    repo = ROOT.parent.parent if ROOT.parent.name == "SAIG-60" else ROOT.parent
    candidates = [repo / "model/z-image/files"]
    candidates.extend(r / ".image-models/z-image-turbo" for r in roots
                      if (r / ".image-models/z-image-turbo/.verified").is_file())
    for weights in candidates:
        if all((weights / name).is_file() for name in (
                "tokenizer/tokenizer.json", "transformer/0.safetensors",
                "transformer/1.safetensors", "text_encoder/0.safetensors",
                "text_encoder/1.safetensors", "vae/0.safetensors")):
            return python, weights
    return None


def generate(name):
    config = runtime()
    if not config:
        raise ValueError("本机生图模型未就绪，已保留原图。")
    if not SLOT.acquire(blocking=False):
        raise ValueError("本机正在绘制另一张商品图，请稍后再试。")
    try:
        python, weights = config
        with tempfile.TemporaryDirectory(prefix="market30-art-") as tmp:
            env = dict(HOME=tmp, TMPDIR=tmp, HF_HOME=tmp, MPLCONFIGDIR=tmp,
                       PATH="/usr/bin:/bin", HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1",
                       HF_HUB_DISABLE_TELEMETRY="1", HF_HUB_DISABLE_IMPLICIT_TOKEN="1",
                       TOKENIZERS_PARALLELISM="false", TQDM_DISABLE="1")
            result = subprocess.run(
                [str(python), "-I", "-B", str(Path(__file__).resolve()), str(weights)],
                input=name.encode("utf-8"), env=env, cwd=tmp, timeout=180,
                stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, check=True)
            raw = result.stdout
            if not (24 <= len(raw) <= 128 * 1024 and raw[:4] == b"RIFF" and raw[8:12] == b"WEBP"):
                raise ValueError("本机生成的图片格式异常，已保留原图。")
            return raw
    except (OSError, subprocess.SubprocessError):
        raise ValueError("本机生图未完成，已保留原图。请稍后重试。") from None
    finally:
        SLOT.release()


def draw(weights, name):
    from mflux.models.z_image.variants.z_image import ZImage

    subject = "一块三角形切片蛋糕，金黄松软的蛋糕胚，简洁的奶油夹层" if name == "蛋糕" else name
    prompt = ("市集小店的商品插画，画面正中央只有一个完整的" + subject +
              "。略微俯视的四分之三视角，单品清晰，居中占画面高度七成，四周宽松留白。"
              "复古日系平面插画，精致的深棕色轮廓线，柔和的橙黄和暖白色块，"
              "浅奶油色纯色背景，底部一点椭圆投影。画面无字，无商标，无边框，无人物。")
    model = ZImage(model_path=weights)
    result = model.generate_image(seed=secrets.randbits(31), prompt=prompt,
                                  width=576, height=352, num_inference_steps=7, guidance=0.0)
    if result.image.size != (576, 352):
        raise ValueError("Unexpected dimensions")
    return result.image


if __name__ == "__main__":
    with contextlib.redirect_stdout(sys.stderr):
        image = draw(sys.argv[1], sys.stdin.buffer.read(128).decode("utf-8"))
    image.save(sys.stdout.buffer, format="WEBP", quality=89)

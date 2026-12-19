"""Private MLX worker. Only model results cross stdout. No prompt or image files."""
import base64
import contextlib
import io
import json
import secrets
import sys

from local_image import CHECKPOINT, HEIGHT, STEPS, WIDTH


def draw(model, prompt):
    generated = model.generate_image(seed=secrets.randbits(31), prompt=prompt, width=WIDTH,
                                     height=HEIGHT, num_inference_steps=STEPS, guidance=0.0)
    if generated.image.size != (WIDTH, HEIGHT):
        raise ValueError("Unexpected dimensions")
    output = io.BytesIO()
    generated.image.save(output, format="PNG")
    return {"base64": base64.b64encode(output.getvalue()).decode("ascii")}


def main():
    stream = sys.stdout
    with contextlib.redirect_stdout(sys.stderr):
        from mflux.models.z_image.variants.z_image import ZImage
        model = ZImage(model_path=str(CHECKPOINT))
        print(json.dumps({"ready": True}), file=stream, flush=True)
        for line in sys.stdin:
            try:
                result = draw(model, json.loads(line)["prompt"])
            except Exception:
                result = {"error": True}
            print(json.dumps(result), file=stream, flush=True)
            del line, result


if __name__ == "__main__":
    main()

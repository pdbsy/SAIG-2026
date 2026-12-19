from resources import MODEL as MODEL_ROOT_DIR
"""A supplementary static-scene score. Never infer identities or label subjects."""

from functools import lru_cache
from pathlib import Path
import hashlib
import numpy as np
from object_vision import features


@lru_cache(maxsize=2)
def load_context(version="interaction.npz"):
    root = MODEL_ROOT_DIR / "street-interaction-v1"
    model = root / "files" / version
    expected = {
        name: sha
        for sha, name in (line.split() for line in (root / "SHA256SUMS").read_text().splitlines())
    }["files/" + version]
    with model.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != expected:
            raise RuntimeError("模型校验失败 " + version)
    with np.load(model, allow_pickle=False) as params:
        return {k: params[k] for k in params.files}


def scene_hint(image):
    model = load_context()
    x = features([image])[0]
    if (model["reference"] @ x).max() < model["minimum"]:
        return None
    score = float(x @ model["weight"] + model["bias"])
    return score if score >= model["threshold"] else None


@lru_cache(maxsize=1)
def cutoff():
    import json

    root = MODEL_ROOT_DIR / "street-interaction-v1"
    metadata = (root / "files" / "calibration.json").read_bytes()
    hashes = dict(
        (name, digest)
        for digest, name in (line.split() for line in (root / "SHA256SUMS").read_text().splitlines())
    )
    if hashlib.sha256(metadata).hexdigest() != hashes["files/calibration.json"]:
        raise RuntimeError("模型校验失败 calibration.json")
    return float(json.loads(metadata)["threshold"])


def scene_decision(image, balanced=False, real=False):
    """Abstain outside the training distribution and defer to body pose evidence."""
    model = load_context("balanced.npz" if balanced else "interaction.npz")
    threshold = float(model["threshold"]) if balanced else cutoff()
    x = features([image])[0]
    similarity = float((model["reference"] @ x).max())
    if real == "field2":
        from photo_context import context_model, mirrored_review

        # An import can contain drawings and photos together. Use the
        # illustration head only inside its original calibrated support
        # and when its nearest training view beats the nearest photograph.
        if similarity >= float(model["minimum"]) and similarity > float(
            (context_model("04b")["reference"] @ x).max()
        ):
            margin = float(x @ model["weight"] + model["bias"]) - threshold
            if -0.5 * threshold <= margin < 0:
                return None
            return margin, margin >= 0
        return mirrored_review(image, x)
    if real == "field":
        from photo_context import action_review

        return action_review(image, x)
    if similarity < float(model["minimum"]):
        if real:
            from real_scene import photo_decision, photo_decision_v2

            return photo_decision_v2(x) if real == "v2" else photo_decision(x)
        return None
    score = float(x @ model["weight"] + model["bias"])
    # Below the decision boundary, ambiguous pictures still need geometric evidence.
    if threshold * 0.5 <= score < threshold:
        return None
    return score, score >= threshold

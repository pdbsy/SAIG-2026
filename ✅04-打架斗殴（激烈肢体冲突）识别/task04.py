"""Local multi-person pose-pair review with timestamped evidence."""

from itertools import combinations
from collections import defaultdict
from time import perf_counter
from action_pose import (
    body_poses,
    basic_quality,
    pair_features,
    classify,
    refine_pose_by_flip,
    S,
    H,
    E,
    W,
)


def interaction_gate(features):
    return bool(
        features[0] <= 2.5 and features[2] <= 0.80 and features[3] <= 0.80 and features[7] <= 0.35
    )


def run(frames, options):
    starts = perf_counter()
    rows = []
    by_camera = defaultdict(list)
    pair_count = 0
    for frame in frames:
        scene = None
        if options.get("sceneFirst"):
            from context_review import scene_decision

            scene = scene_decision(
                frame["image"], options.get("balanced", False), options.get("realScene", False)
            )
        # A positive scene score is only a review cue.  Keep the geometric
        # branch active so a scene classifier cannot suppress a real pose pair.
        poses = body_poses(frame["image"], min_people=2, fast=options.get("quick", False))
        candidates = [p for p in poses if basic_quality(p, S + H)]
        positive = []
        refined = {}
        for (ai, a), (bi, b) in combinations(enumerate(candidates), 2):
            features = pair_features(a["points"], b["points"])
            # Avoid apparent interactions between pedestrians at different depth.
            if not interaction_gate(features):
                continue
            pair_count += 1
            quality = basic_quality(a, S + H + E + W) and basic_quality(b, S + H + E + W)
            probability = classify(features, "pair")
            if (
                not quality
                or probability < 0.77
                and (probability >= 0.55 or min(a["score"], b["score"]) < 0.40)
            ):
                # A marginal pose or near-boundary estimate gets a second
                # viewpoint via standard horizontal flip test-time augmentation.
                # Reuse refined points when a person participates in several pairs.
                for idx, person in ((ai, a), (bi, b)):
                    if idx not in refined:
                        refined[idx] = refine_pose_by_flip(frame["image"], person)
                af, bf = refined[ai], refined[bi]
                if basic_quality(af, S + H + E + W) and basic_quality(bf, S + H + E + W):
                    second_features = pair_features(af["points"], bf["points"])
                    second_probability = classify(second_features, "pair")
                    if interaction_gate(second_features):
                        probability = second_probability
                        quality = True
            if quality and probability >= 0.77:
                abox, bbox = a["box"], b["box"]
                merged = [
                    min(abox[0], bbox[0]),
                    min(abox[1], bbox[1]),
                    max(abox[2], bbox[2]),
                    max(abox[3], bbox[3]),
                ]
                positive.append([*merged, "激烈肢体冲突待复核", probability])
        context = None
        if scene is not None:
            if scene[1]:
                context = scene[0]
        elif not positive and options.get("context", False):
            from context_review import scene_hint

            context = scene_hint(frame["image"])
        alert = bool(positive) or context is not None
        if context is not None:
            desc = f"全图出现需复核的互动姿态，场景分 {context:.2f}，无可靠双人定位。请联看前后图片。"
        elif alert:
            desc = f"发现 {len(positive)} 组近距离肢体异常姿态，需联看前后图片人工复核。"
        elif scene is not None:
            desc = f"全图互动场景分 {scene[0]:.2f}，未达到提示门限。"
        elif len(candidates) >= 2:
            desc = "未达到肢体冲突姿态门限，仍需结合前后行为。"
        else:
            desc = "有效身体姿态不足两人，当前图片无法判断肢体互动。"
        if scene is not None and options.get("realScene") == "field2" and abs(scene[0]) < 0.2:
            desc += "分数接近门限，请结合相邻画面区分打闹、表演和冲突。"
        row = {
            "id": frame["id"],
            "text": desc,
            "boxes": positive,
            "alert": alert,
            "path": "scene" if scene is not None else "pose",
        }
        rows.append(row)
        by_camera[frame["camera"]].append(row)
    for camera_rows in by_camera.values():
        for i, row in enumerate(camera_rows):
            if row["alert"]:
                row["evidence_before"] = [r["id"] for r in camera_rows[max(0, i - 5) : i]]
                row["evidence_after"] = [r["id"] for r in camera_rows[i + 1 : i + 6]]
                row["text"] += (
                    f" 同位置前 {len(row['evidence_before'])} 张、后 {len(row['evidence_after'])} 张可供回看。"
                )
    alerted = sum(r["alert"] for r in rows)
    elapsed = perf_counter() - starts
    return {
        "summary": f"{alerted} 张图片包含待复核肢体冲突姿态。",
        "metrics": [
            ["图片数", str(len(rows))],
            ["近距离配对数", str(pair_count)],
            ["待复核图片", str(alerted)],
            ["本次平均处理", f"{elapsed / max(len(rows), 1):.2f} 秒/张"],
        ],
        "rows": rows,
        "notes": (
            [
                "全图分数只用于与合成训练场景接近的图片，其他图片自动转入多尺度姿态分析。快速模式不执行慢速定位。姿态不足的画面需人工核对。全图分数不是概率。"
            ]
            if options.get("sceneFirst") and not options.get("realScene")
            else []
        )
        + (
            ["全图补查已开启。SigLIP2 场景分类头仅在与合成训练分布足够接近时补充提示，场景分不是概率。"]
            if options.get("context")
            else []
        )
        + (
            [
                "实拍模型使用赛场冲突、正常运动接触、舞蹈与排演照片。接近训练插画的输入会单独复核。场景分是分类差值，无法推断意图。低相似场景回退至身体姿态。"
            ]
            if options.get("realScene") in ("field", "field2")
            else ["实拍域试验头已开启。训练正类为历史重演的激烈互动代理。"]
            if options.get("realScene")
            else []
        )
        + [
            "YOLOX-S + RTMPose-M 多人体定位与身体关键点，只有一人时补查第二人体。合成姿态头学习近距离互动特征，包括拥抱、跳舞、打闹等区分样本。",
            "静态姿态无法证明冲突行为。提示含同摄像位置前后最多各 5 张已导入图片，缺失的证据留空。",
            "不使用面部和身份信息，仅输出待人工复核的姿态提示。",
        ],
    }

"""Local posture and observation-duration review."""

from collections import defaultdict
from math import hypot
from action_pose import body_poses, basic_quality, fall_features, classify, iou, pose


def match_tracks(tracks, candidates, time, max_gap):
    """Greedy one-to-one association from spatial overlap only, per camera."""
    edges = []
    for j, candidate in enumerate(candidates):
        box = candidate["box"]
        for k, track in enumerate(tracks):
            if time - track["last"] > max_gap:
                continue
            previous = track["box"]
            overlap = iou(box, previous)
            displacement = hypot(
                (box[0] + box[2] - previous[0] - previous[2]) / 2,
                (box[1] + box[3] - previous[1] - previous[3]) / 2,
            )
            if overlap >= 0.10 or displacement <= 0.065:
                edges.append((overlap - displacement, j, k))
    used_candidates, used_tracks, output = set(), set(), []
    for _, j, k in sorted(edges, reverse=True):
        if j in used_candidates or k in used_tracks:
            continue
        used_candidates.add(j)
        used_tracks.add(k)
        track = tracks[k].copy()
        track.update(box=candidates[j]["box"], last=time)
        output.append((candidates[j], track))
    for j, candidate in enumerate(candidates):
        if j not in used_candidates:
            output.append((candidate, {"box": candidate["box"], "first": time, "last": time}))
    return output


def retry_partial_pose(image, person):
    """Re-estimate poorly framed joints in a wider region for an isolated person."""
    left, top, right, bottom = person["box"]
    dx, dy = (right - left) * 0.40, (bottom - top) * 0.20
    wider = [max(0.0, left - dx), max(0.0, top - dy), min(1.0, right + dx), min(1.0, bottom + dy)]
    points, strengths = pose(image, wider)
    revised = dict(person, points=points, strengths=strengths, box=wider)
    return revised if basic_quality(revised) >= 0.45 else person


def run(frames, options):
    dwell = max(0, float(options.get("dwell", 10)))
    gap = max(1, float(options.get("max_gap", 5)))
    camera_tracks = defaultdict(list)
    scene_tracks = {}
    rows = []
    total = 0
    events = 0
    for frame in frames:
        time = frame["t"]
        camera = frame["camera"]
        photo = None
        if options.get("photoFall"):
            from real_fall import photo_decision

            photo = photo_decision(frame["image"], options.get("photoFall"))
        # Known-domain normal photo context can avoid costly body inference;
        # positive photo context still requests fast localized pose evidence.
        if photo is not None:
            if options.get("photoFall")=="fusion" and not photo["candidate"] and not photo.get("rest_veto"):
                # Generic scene negativity is insufficient to discard a strong
                # localized body pose. Only specific high-detail rest evidence
                # can veto the body cue.
                poses = body_poses(frame["image"], rotation_search=True)
            else:
                poses = body_poses(frame["image"], rotation_search=True, fast=True) if photo["candidate"] else []
        else:
            poses = body_poses(frame["image"], rotation_search=True)
        total += len(poses)
        candidates = []
        uncertain = 0
        boxes = []
        for person in poses:
            if len(poses) == 1 and not basic_quality(person):
                person = retry_partial_pose(frame["image"], person)
            if not basic_quality(person):
                uncertain += 1
                boxes.append([*person["box"], "姿态不完整", person["score"]])
                continue
            score = classify(fall_features(person["points"]), "fall")
            if score >= 0.77:
                candidates.append({"box": person["box"], "score": score})
            else:
                boxes.append([*person["box"], "未见倒地姿态线索", 1 - score])
        matches = match_tracks(camera_tracks[camera], candidates, time, gap)
        camera_tracks[camera] = [track for _, track in matches]
        durations = [track["last"] - track["first"] for _, track in matches]
        alert = any(d >= dwell for d in durations)
        for candidate, track in matches:
            length = track["last"] - track["first"]
            label = f"疑似倒地，已观察 {length:g} 秒"
            boxes.append([*candidate["box"], label, candidate["score"]])
            if length >= dwell and not track.get("reported"):
                events += 1
                track["reported"] = True
        scene_only = photo is not None and photo["candidate"] and not matches
        if scene_only:
            old = scene_tracks.get(camera)
            first = old["first"] if old and time - old["last"] <= gap else time
            reported = bool(old and time - old["last"] <= gap and old.get("reported"))
            elapsed = time - first
            scene_tracks[camera] = {"first": first, "last": time, "reported": reported or elapsed >= dwell}
            alert = elapsed >= dwell
            if alert and not reported:
                events += 1
            sentence = f"全图倒地外观线索（未可靠定位），同位置已观察 {elapsed:g} 秒。"
            sentence += " 请人工复核原图，无个体连续定位证据。" if alert else " 尚待补充样本。"
        elif matches:
            scene_tracks.pop(camera,None)
            sentence = f"疑似倒地 {len(matches)} 处，最长已观察 {max(durations):g} 秒。"
            sentence += " 请人工复核。" if alert else " 尚待补充连续样本。"
        else:
            scene_tracks.pop(camera,None)
            sentence = "实拍域普通活动场景，未达到外观提示门限。" if photo is not None else "当前图片未检出达到姿态门限的倒地线索。"
        if uncertain:
            sentence += f" {uncertain} 处姿态信息不足。"
        row={"id": frame["id"], "text": sentence, "boxes": boxes, "alert": alert}
        if photo is not None:
            row["photo_scene"]={"candidate":photo["candidate"],"score":photo["score"],"localized":bool(matches),"rest_veto":photo.get("rest_veto",False)}
        rows.append(row)
    return {
        "summary": f"{events} 个达到观察时长的疑似倒地事件，需人工复核。",
        "metrics": [
            ["图片", str(len(frames))],
            ["姿态候选人数", str(total)],
            ["达到时长的事件", str(events)],
            ["当前阈值", f"{dwell:g} 秒"],
        ],
        "rows": rows,
        "notes": (["实拍域实验头只确认场景视觉代理；全图线索不表示已定位同一人，持续时间只代表同位置样本中的持续线索。"] if options.get("photoFall") else []) + [
            "YOLOX-S 多尺度定位，必要时旋转图像补充横向人体定位，RTMPose-M 身体关节推理与合成关节训练的姿态分类头。",
            "只处理已授权静态图片序列，时间为样本时间戳。相邻样本间隔超过 %.1f 秒，或连续图片无同位置线索时重新开始观察。无法证明未拍摄时段内的实际情况。"
            % gap,
            "置信值属于模型和分类头的估计，仅供人工复核，不能用于身份推断或健康诊断。",
        ],
    }

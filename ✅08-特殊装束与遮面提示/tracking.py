from math import hypot
from action_pose import iou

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



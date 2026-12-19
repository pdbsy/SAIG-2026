"""Optional second object detector. The network never fetches files at inference."""
from functools import lru_cache
from weights import model_file

@lru_cache(maxsize=1)
def network():
    for f in ['config.json','preprocessor_config.json','model.safetensors']:
        directory = str(model_file('rtdetr/' + f).parent)
    import torch
    from transformers import RTDetrForObjectDetection, RTDetrImageProcessor
    torch.set_num_threads(min(torch.get_num_threads(),4))
    net = RTDetrForObjectDetection.from_pretrained(directory, local_files_only=True, use_safetensors=True)
    return net.eval(), RTDetrImageProcessor.from_pretrained(directory,local_files_only=True)

def detections(image):
    import torch
    net, proc = network()
    with torch.inference_mode():
        outputs = net(**proc(images=image,return_tensors="pt"))
        rows = proc.post_process_object_detection(outputs, threshold=0.30, target_sizes=[(1,1)])[0]
    return [(int(label),float(score),[min(1.,max(0.,p)) for p in box]) for label,score,box in
            zip(rows["labels"].tolist(),rows["scores"].tolist(),rows["boxes"].tolist()) if label in (0,1,2,3,5,7)]

def predict(image):
    from task01 import overlap
    output=[]
    for label,score,box in sorted(detections(image),key=lambda d:-d[1]):
        kind={0:'行人',1:'非机动车'}.get(label,'机动车')
        if not any(overlap(box,b[:4])>.58 and kind==b[4] for b in output):
            output.append([*box,kind,score])
    return output

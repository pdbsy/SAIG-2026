"""Optional isolated pywhispercpp worker. Audio goes through stdin only."""
import io
import json
import sys
import wave
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent / '.voice-runtime'))
import numpy as np
from pywhispercpp.model import Model

with wave.open(io.BytesIO(sys.stdin.buffer.read()), 'rb') as clip:
    audio = np.frombuffer(clip.readframes(clip.getnframes()), dtype='<i2').astype(np.float32) / 32768.0
peak = float(np.max(np.abs(audio)))
if 0 < peak < 0.5:
    audio *= min(4.0, 0.7 / peak)
model = Model(sys.argv[1], n_threads=4, language='zh', print_realtime=False, print_progress=False,
              context_params={'use_gpu': False}, no_timestamps=True, suppress_nst=True,
              initial_prompt='机器人咖啡厅操作指令：查看班次、开始培训、朗读培训、完成培训、班前报时、开启班前提醒、开始上岗、暂停计时、继续计时、下岗结算、查看结算、打开大字、停、确认急停、没事、下周一上午九点到十一点、复制上一周。')
segments = model.transcribe(audio)
print(json.dumps({'text': ''.join(segment.text for segment in segments)}, ensure_ascii=False))

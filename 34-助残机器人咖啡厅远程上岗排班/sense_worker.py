"""Local Mandarin ASR. One isolated model, independent streams, no audio files."""
import json
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE / '.sense-runtime'), str(HERE / '.voice-runtime')]
import numpy as np
import sherpa_onnx


def run():
    root = HERE / 'models' / 'sense-voice'
    model = sherpa_onnx.OfflineRecognizer.from_sense_voice(
        model=str(root / 'model.int8.onnx'), tokens=str(root / 'tokens.txt'),
        num_threads=3, language='zh', use_itn=True)
    print('ready', flush=True)
    source = sys.stdin.buffer
    while header := source.read(4):
        size = int.from_bytes(header, 'little')
        if len(header) != 4 or not 0 < size <= 480000 or size % 2:
            break
        pcm = source.read(size)
        if len(pcm) != size:
            break
        stream = model.create_stream()
        stream.accept_waveform(16000, np.frombuffer(pcm, dtype='<i2').astype('float32') / 32768)
        model.decode_stream(stream)
        print(json.dumps(stream.result.text.strip()[:300]), flush=True)
        del stream, pcm


if __name__ == '__main__':
    run()

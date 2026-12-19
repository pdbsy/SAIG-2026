"""Browser adaptation of OpenDive's offline speech path, with local-only audio."""
import io
import array
import json
import os
import select
import shutil
import socket
import subprocess
import sys
import threading
import time
import urllib.request
import wave
from pathlib import Path

HERE = Path(__file__).resolve().parent


class VoiceError(ValueError):
    pass


def clean_environment():
    return {name: os.environ[name] for name in ('PATH', 'HOME', 'LANG', 'LC_ALL', 'TMPDIR') if name in os.environ}


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class VoiceService:
    def __init__(self):
        self.lock = threading.Lock()
        self.process = None
        self.sense = None
        self.sense_failed = False
        self.url = None
        self.opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())

    def model(self):
        for filename in ('ggml-small.bin', 'ggml-small-q5_1.bin', 'ggml-base.bin', 'ggml-base-q5_1.bin'):
            path = HERE / 'models' / filename
            if path.is_file() and path.stat().st_size > 40_000_000:
                return path
        return None

    def runtime(self):
        if shutil.which('whisper-server'):
            return 'whisper.cpp'
        if (HERE / '.voice-runtime' / 'pywhispercpp').is_dir():
            return 'pywhispercpp'
        return None

    def sense_ready(self):
        root = HERE/'models'/'sense-voice'
        return (not self.sense_failed and os.name=='posix'
                and (HERE/'.sense-runtime'/'sherpa_onnx').is_dir()
                and (root/'model.int8.onnx').is_file() and (root/'tokens.txt').is_file())

    def status(self):
        captions = self.sense_ready()
        model = self.model()
        ready = bool(captions or (model and self.runtime()))
        return {'ready': ready, 'liveCaptions': captions,
                'engine': 'OpenDive · 本地 SenseVoice' if captions else 'OpenDive · 本地 Whisper',
                'model': 'SenseVoice int8' if captions else model.name if model else None,
                'message': '本地语音引擎可用，按大按钮开始说话。' if ready else '本地语音尚未就绪，请使用文字指令或手动操作。'}

    def _stop_sense(self):
        proc,self.sense=self.sense,None
        if proc is None:
            return
        if proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(timeout=2)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()
        proc.stdin.close()
        proc.stdout.close()

    def _mandarin(self,pcm):
        if self.sense is None or self.sense.poll() is not None:
            self._stop_sense()
            self.sense=subprocess.Popen([sys.executable,'-B',str(HERE/'sense_worker.py')],
                stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,env=clean_environment())
            if not select.select([self.sense.stdout],[],[],8)[0] or self.sense.stdout.readline(32)!=b'ready\n':
                raise OSError('ASR unavailable')
        self.sense.stdin.write(len(pcm).to_bytes(4,'little')+pcm)
        self.sense.stdin.flush()
        if not select.select([self.sense.stdout],[],[],8)[0]:
            raise TimeoutError()
        return json.loads(self.sense.stdout.readline(4096))

    def close(self):
        self._stop_sense()
        if self.process and self.process.poll() is None:
            self.process.terminate()
            try:
                self.process.wait(timeout=3)
            except subprocess.TimeoutExpired:
                self.process.kill()
                self.process.wait()
        self.process = None

    def ensure_server(self):
        if self.process and self.process.poll() is None:
            return
        with socket.socket() as probe:
            probe.bind(('127.0.0.1', 0))
            port = probe.getsockname()[1]
        self.url = f'http://127.0.0.1:{port}'
        self.process = subprocess.Popen([shutil.which('whisper-server'), '--host', '127.0.0.1', '--port', str(port), '-m', str(self.model()), '-l', 'zh'],
                                        stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, env=clean_environment())
        for _ in range(100):
            if self.process.poll() is not None:
                break
            try:
                with self.opener.open(self.url + '/health', timeout=0.5) as response:
                    if response.status == 200:
                        return
            except OSError:
                pass
            time.sleep(.1)
        self.close()
        raise VoiceError('本地语音引擎启动失败，请使用文字指令。')

    @staticmethod
    def validate(wav):
        try:
            with wave.open(io.BytesIO(wav), 'rb') as audio:
                if (audio.getnchannels(), audio.getsampwidth(), audio.getframerate()) != (1, 2, 16000):
                    raise VoiceError('音频格式须为 16 kHz 单声道 PCM。')
                frames = audio.getnframes()
                pcm = audio.readframes(frames)
                if not 1600 <= frames <= 16_000 * 15 or len(pcm) != frames * 2:
                    raise VoiceError('语音片段须在 0.1 至 15 秒内。')
                samples = array.array('h')
                samples.frombytes(pcm)
                if sys.byteorder != 'little':
                    samples.byteswap()
                voiced = 0
                for offset in range(0, len(samples), 320):
                    block = samples[offset:offset+320]
                    if sum(sample * sample for sample in block) > len(block) * 220 ** 2:
                        voiced += 1
                    if voiced >= 8:
                        break
                else:
                    raise VoiceError('未检测到足够清晰的语音，请再说一次。')
                return pcm
        except (wave.Error, EOFError):
            raise VoiceError('无法读取音频，请重试。') from None

    def transcribe(self, wav, *, preview=False):
        pcm = self.validate(wav)
        if not self.status()['ready']:
            raise VoiceError('本地语音尚未就绪，请先使用文字指令。')
        # A preview is display-only and can be dropped if the worker is busy.
        if preview and self.lock.locked():
            return ''
        with self.lock:
            if self.sense_ready():
                try:
                    text = self._mandarin(pcm)
                    if not isinstance(text, str):
                        raise ValueError()
                    if not text and not preview:
                        raise VoiceError('没有识别到清晰指令，请再说一次。')
                    return text[:300]
                except (OSError, ValueError, subprocess.SubprocessError):
                    self._stop_sense()
                    self.sense_failed = True
            if preview:
                return ''
            if not self.model() or not self.runtime():
                raise VoiceError('本地语音识别未完成，请重试或使用文字指令。')
            try:
                if self.runtime() == 'pywhispercpp':
                    result = subprocess.run([sys.executable, str(HERE / 'whisper_worker.py'), str(self.model())], input=wav,
                                            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=50, env=clean_environment(), check=True)
                    text = json.loads(result.stdout)['text']
                else:
                    self.ensure_server()
                    boundary = 'SAIG34OpenDiveAudio'
                    instruction_prompt = '机器人咖啡厅操作指令：查看班次、开始培训、朗读培训、完成培训、班前报时、开启班前提醒、开始上岗、暂停计时、继续计时、下岗结算、查看结算、打开大字、停、确认急停、没事、下周一上午九点到十一点、复制上一周。'
                    fields = b''.join(f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode() for k,v in [('language','zh'),('response_format','json'),('temperature','0.0'),('prompt',instruction_prompt)])
                    body = fields + f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="speech.wav"\r\nContent-Type: audio/wav\r\n\r\n'.encode() + wav + f'\r\n--{boundary}--\r\n'.encode()
                    req = urllib.request.Request(self.url + '/inference', body, {'Content-Type': f'multipart/form-data; boundary={boundary}'})
                    with self.opener.open(req, timeout=50) as response:
                        text = json.loads(response.read(100_000))['text']
            except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError):
                raise VoiceError('本地语音识别未完成，请重试或使用文字指令。') from None
        text = text.strip()
        if not text:
            raise VoiceError('没有识别到清晰指令，请再说一次。')
        return text[:300]

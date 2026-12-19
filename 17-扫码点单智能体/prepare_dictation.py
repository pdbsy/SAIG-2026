"""Build same-origin browser assets from pinned, unmodified upstream archives."""
import base64
import hashlib
import re
import sys
import tarfile
import zipfile
from pathlib import Path
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parent
OUT = ROOT / 'models/web'
FILES = {
    'vosk-browser.tgz': ('https://registry.npmjs.org/vosk-browser/-/vosk-browser-0.0.8.tgz',
                         'fd16fc7e64c935d7a79cf07c8f67d84232b6485376a59144af8a234979a9a4b4'),
    'zh.zip': ('https://alphacephei.com/vosk/models/vosk-model-small-cn-0.22.zip',
               '3af8b0e7e0f835ae9d414ce5df580237a3cfb08d586c9fbbb0f7ff29ad5b14ba'),
    'en.zip': ('https://alphacephei.com/vosk/models/vosk-model-small-en-us-0.15.zip',
               '30f26242c4eb449f948e42cb302dd7a686cb29a3423a8367f99ff41780942498')
}


def build(source):
    OUT.mkdir(parents=True,exist_ok=True)
    for filename,(url,digest) in FILES.items():
        archive=source/filename
        if not archive.exists():
            with urlopen(url,timeout=90) as response:
                data=response.read()
            if hashlib.sha256(data).hexdigest()!=digest:
                raise ValueError('Incomplete or changed download: '+filename)
            archive.write_bytes(data)
        if hashlib.sha256(archive.read_bytes()).hexdigest()!=digest:
            raise ValueError('Archive mismatch: '+filename)
        if filename.endswith('.tgz'):
            # Split out the bundled worker so the ordering page never needs
            # blob workers, eval, external code or external network access.
            with tarfile.open(archive) as package:
                script=package.extractfile('package/dist/vosk.js').read().decode()
            match=re.search(r"var WorkerFactory = createBase64WorkerFactory\('([^']+)'[^\n]+",script)
            worker=base64.b64decode(match[1],validate=True).decode()
            # Safari private mode / limited IndexedDB quotas must not prevent
            # loading a model. Keep the expanded copy in memory only and let
            # HTTP cache the immutable compressed archive.
            worker=worker.replace('this.Vosk.FS.mount(this.Vosk.IDBFS, {}, storagePath);','')
            worker=worker.replace('return this.Vosk.syncFilesystem(true);','')
            worker=worker.replace('return this.Vosk.syncFilesystem(false);','')
            (OUT/'worker.js').write_text(worker)
            (OUT/'vosk.js').write_text(script[:match.start()] +
                "var WorkerFactory = function(){return new Worker('/dictation/worker.js')};" +
                script[match.end():], encoding='utf-8')
        else:
            with zipfile.ZipFile(archive) as src, tarfile.open(OUT/(archive.stem+'.tar.gz'),'w:gz',compresslevel=5) as dest:
                for entry in src.infolist():
                    path=Path(entry.filename)
                    if path.is_absolute() or '..' in path.parts:
                        continue
                    info=tarfile.TarInfo('model/'+'/'.join(path.parts[1:]))
                    if entry.is_dir():
                        info.type=tarfile.DIRTYPE
                        info.mode=0o755
                        dest.addfile(info)
                        continue
                    info.size=entry.file_size
                    with src.open(entry) as data:
                        dest.addfile(info,data)
    (OUT/'LICENSE').write_bytes((ROOT/'DICTATION-LICENSE.txt').read_bytes())
    (OUT/'NOTICE').write_bytes((ROOT/'DICTATION-NOTICE.txt').read_bytes())


if __name__=='__main__':
    import tempfile
    with tempfile.TemporaryDirectory() as tmp:
        build(Path(sys.argv[1]) if len(sys.argv)>1 else Path(tmp))


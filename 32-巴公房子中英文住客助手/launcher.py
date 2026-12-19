"""Cross-platform, cloud-only launcher. Requires only Python 3.11+."""
import argparse
import errno
import getpass
import json
import os
from pathlib import Path
import sys
import subprocess
import threading
import warnings
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent
HOST = '127.0.0.1'
DEFAULT_PORT = 8732


class SetupError(Exception):
    """Only pass instructions that are safe to display."""


def check_files():
    if sys.version_info < (3, 11):
        raise SetupError('Python 3.11+ required. Install Python from https://www.python.org/downloads/')
    for name in ('server.py', 'qwen.py', 'static/index.html', 'static/app.js',
                 'static/desk.js', 'static/travel.js', 'static/style.css', 'static/appearance.js',
                 'static/appearance.css', 'static/af-frame.svg', 'static/af-rule.svg',
                 'static/af-crayon-hand.woff2', 'static/catalog.json', 'static/metro.json',
                 'static/streets.json'):
        file = ROOT / name
        if not file.is_file() or not file.stat().st_size:
            raise SetupError(f'缺少 {name}，请重新完整解压项目。')
        if name.endswith('.json'):
            try:
                json.loads(file.read_text(encoding='utf-8'))
            except ValueError:
                raise SetupError(f'{name} 内容损坏，请重新解压。') from None


def workspace_key():
    """Only use the shared loader in the original development tree on macOS."""
    if sys.platform != 'darwin' or ROOT.parts[-2:] != ('SAIG-60', '32'):
        return ''
    hub = ROOT.parents[1] / '演示中心'
    if not (hub / 'cloud_service.py').is_file():
        return ''
    sys.path.insert(0, str(hub))
    try:
        from cloud_service import configuration
        env, _ = configuration('32', os.environ)
        return env['SAIG_API_KEY']
    except (ImportError, RuntimeError, KeyError):
        return ''
    finally:
        sys.path.pop(0)


def configure():
    import qwen
    if qwen.MODEL not in qwen.MODELS:
        raise SetupError('SAIG_CHAT_MODEL 只支持 ' + ' / '.join(qwen.MODELS))
    try:
        name = qwen.key_name()
    except qwen.Unavailable:
        raise SetupError('SAIG32_BASE_URL 应为 HTTPS 基础地址，不可包含账号、查询参数或密钥。') from None
    print('目标模型服务  ' + urlsplit(qwen.base_url()).hostname)
    if name == 'SAIG_API_KEY':
        value = (os.getenv('SAIG32_API_KEY', '').strip() or os.getenv(name, '').strip()
                 or workspace_key())
    else:
        print('自定义接口需要独立密钥。请确认目标服务可信，勿使用比赛默认密钥。')
        value = os.getenv(name, '').strip()
    if not value:
        if not sys.stdin.isatty():
            raise SetupError(f'未配置 {name}。请在终端交互启动或由服务端注入。')
        print('首次使用请提供自己的 API Key。输入隐藏，仅本次进程有效。按 Ctrl+C 取消。')
        try:
            with warnings.catch_warnings():
                warnings.simplefilter('error', getpass.GetPassWarning)
                value = getpass.getpass(f'{name} > ').strip()
        except (getpass.GetPassWarning, EOFError):
            raise SetupError('无法隐藏输入，请使用支持安全输入的终端。') from None
    if name == 'SAIG32_CUSTOM_API_KEY' and value and value in (
            os.getenv('SAIG_API_KEY', '').strip(), os.getenv('SAIG32_API_KEY', '').strip()):
        raise SetupError('自定义服务不能复用比赛接口的密钥，请配置独立授权。')
    os.environ[name] = value
    os.environ['SAIG_CLOUD_ENABLED'] = '1'
    if not qwen.available():
        raise SetupError(f'{name} 为空或格式错误。请检查授权后重新启动。')


def probe():
    import qwen
    print('正在检查模型服务，不发送问答内容…', flush=True)
    try:
        listed = qwen.check_service()
    except qwen.Unavailable as exc:
        raise SetupError({
            'auth': '模型列表访问被拒绝。请检查 API Key、接口地址与访问权限。',
            'busy': '服务限流或额度不足，请核对额度后重试。'
        }.get(str(exc), '无法连接模型服务。请检查网络、TLS 证书和接口地址。')) from None
    if listed:
        print('模型列表包含所选模型。实际推理权限以首次请求为准。')
    else:
        print('服务可达，未能从模型列表确认所选模型。首次问答时将验证推理权限。')


def bind_server(port):
    from server import HotelServer, Handler
    try:
        return HotelServer((HOST, port), Handler)
    except OSError as exc:
        if exc.errno != errno.EADDRINUSE and getattr(exc, 'winerror', None) != 10048:
            raise
        print(f'端口 {port} 已占用，自动分配新端口。原有服务保持运行。')
        return HotelServer((HOST, 0), Handler)


def open_pages(pages):
    # Allowlist the environment inherited by the browser. Never pass an API key.
    keep = {'PATH', 'HOME', 'USER', 'LOGNAME', 'LANG', 'LC_ALL', 'SYSTEMROOT', 'WINDIR',
            'APPDATA', 'LOCALAPPDATA', 'TEMP', 'TMP', 'TMPDIR', 'USERPROFILE', 'DISPLAY',
            'XDG_RUNTIME_DIR', 'DBUS_SESSION_BUS_ADDRESS', 'WAYLAND_DISPLAY'}
    env = {k: v for k, v in os.environ.items() if k.upper() in keep}
    script = ('import sys,webbrowser; '
              'sys.exit(not all([webbrowser.open_new_tab(p) for p in sys.argv[1:]]))')
    try:
        subprocess.run([sys.executable, '-I', '-B', '-c', script, *pages],
                       env=env, timeout=20, check=True)
    except (OSError, subprocess.SubprocessError):
        print('自动打开浏览器失败，请手动打开上方两个链接。', flush=True)


def serve(port, show_browser=True):
    with bind_server(port) as server:
        root = f'http://{HOST}:{server.server_port}'
        pages = (root + '/main', root + '/frontdesk')
        print(f'住客页  {pages[0]}\n前台页  {pages[1]}', flush=True)
        print('请保留此窗口。按 Ctrl+C 结束本次服务，模拟会话随之清空。', flush=True)
        if show_browser:
            threading.Thread(target=open_pages, args=(pages,), daemon=True).start()
        server.serve_forever()


def main():
    parser = argparse.ArgumentParser(description='Bagong House Guest Assistant')
    parser.add_argument('--port', type=int, default=DEFAULT_PORT, help='Preferred loopback port')
    parser.add_argument('--no-browser', action='store_true', help='Print both URLs without opening tabs')
    parser.add_argument('--check', action='store_true', help='Check files only, without network or credentials')
    args = parser.parse_args()
    if not 1 <= args.port <= 65535:
        parser.error('Choose a port from 1 to 65535.')
    try:
        check_files()
        import qwen
        import server
        print(f'Bagong House Guest Assistant   /   Python {sys.version.split()[0]}')
        print(f'{len(server.CATALOG["categories"])} 类指南，{len(server.CATALOG["photos"])} 个实景条目。')
        if args.check:
            print('文件与 Python 环境检查通过，未检查凭据、网络或推理服务。')
            return 0
        configure()
        print(f'Qwen   {qwen.MODEL}   /   仅供本机演示，提问、拟题和翻译可能消耗额度。')
        probe()
        serve(args.port, not args.no_browser)
    except SetupError as exc:
        print(str(exc), file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        print('\n已结束。')
    except (ImportError, KeyError, ValueError, TypeError):
        print('项目文件或数据格式不正确，请重新完整解压。', file=sys.stderr)
        return 1
    except OSError:
        print('无法读取项目或启动本机端口，请检查文件权限和端口设置。', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())

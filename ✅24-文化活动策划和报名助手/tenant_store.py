"""Single-writer tenant storage and operator-only SQLite snapshot maintenance."""
import argparse
from contextlib import closing, contextmanager
import fcntl
import json
import os
from pathlib import Path
import re
import sqlite3
import tempfile

STORED_PROJECTS = ("24",)
SNAPSHOT_PROJECTS = STORED_PROJECTS


class SaveError(Exception):
    pass


def identity(project):
    tenant = os.environ.get("SAIG_TENANT", "")
    if not re.fullmatch(r"[a-z][a-z0-9-]{1,30}", tenant) or project not in SNAPSHOT_PROJECTS:
        raise ValueError("缺少有效的商户或应用配置")
    return tenant, project, 1


def writer_lock(folder):
    lock = (folder / "worker.lock").open("a")
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BaseException:
        lock.close()
        raise
    return lock


def verify(db, owner):
    if db.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
        raise RuntimeError("账本完整性校验失败")
    rows = db.execute("SELECT tenant,project,schema_version,id,payload FROM workspace").fetchall()
    if len(rows) != 1 or rows[0][:4] != (*owner, 1):
        raise RuntimeError("商户、应用或版本与数据卷不一致，拒绝加载")
    payload = json.loads(rows[0][4])
    if not isinstance(payload, dict):
        raise RuntimeError("账本数据格式错误")
    db.execute("SELECT revision,at_utc,actor,operation FROM audit LIMIT 0")
    return payload


def sync_folder(folder):
    fd = os.open(folder, os.O_RDONLY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


@contextmanager
def new_database(path, owner):
    """Publish only a complete, checked database without replacing any previous one."""
    if any(os.path.lexists(str(path) + suffix) for suffix in ("", "-journal", "-wal", "-shm")):
        raise FileExistsError("目标已有数据库或恢复日志，请选择全新路径")
    with tempfile.TemporaryDirectory(prefix=".snapshot-", dir=path.parent) as tmp:
        staged = Path(tmp) / "app.sqlite3"
        staged.touch(mode=0o600)
        with closing(sqlite3.connect(staged)) as db:
            yield db
            verify(db, owner)
        with staged.open("rb") as stream:
            os.fsync(stream.fileno())
        os.link(staged, path)
        sync_folder(path.parent)


def snapshot(source, target, project):
    owner = identity(project)
    if source.is_symlink() or not source.is_file():
        raise FileNotFoundError("缺少源数据库或备份文件")
    with closing(sqlite3.connect(source.resolve().as_uri() + "?mode=ro", uri=True)) as db:
        with new_database(target, owner) as out:
            db.backup(out)


def backup(project, directory, filename):
    snapshot(Path(directory) / "app.sqlite3", Path(filename), project)


def restore(project, directory, filename):
    folder = Path(directory)
    with writer_lock(folder):
        if os.path.lexists(folder / "provision"):
            raise RuntimeError("恢复目标不能含开账标志，请选择未初始化的新卷")
        snapshot(Path(filename), folder / "app.sqlite3", project)


class TenantStore:
    def __init__(self, project, initial, directory="/state"):
        if project not in STORED_PROJECTS:
            raise ValueError("该应用不使用快照工作区")
        owner = identity(project)
        folder = Path(directory)
        self.lock = writer_lock(folder)
        path = folder / "app.sqlite3"
        marker = folder / "provision"
        self.db = None
        try:
            if os.path.lexists(marker):
                if marker.is_symlink() or not marker.is_file() or marker.read_text().strip() != ":".join(owner[:2]):
                    raise RuntimeError("开账标志与商户或应用不一致")
            elif not path.exists():
                raise RuntimeError("缺失账本且未经首次开账授权，请核查数据卷或恢复备份")
            if not path.exists():
                with new_database(path, owner) as db, db:
                    db.execute("""CREATE TABLE workspace (
                        id INTEGER PRIMARY KEY CHECK(id=1), tenant TEXT NOT NULL, project TEXT NOT NULL,
                        schema_version INTEGER NOT NULL, payload TEXT NOT NULL)""")
                    db.execute("""CREATE TABLE audit (
                        revision INTEGER PRIMARY KEY, at_utc TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                        actor TEXT NOT NULL, operation TEXT NOT NULL)""")
                    db.execute("INSERT INTO workspace VALUES(1,?,?,?,?)",
                               (*owner, json.dumps(initial, allow_nan=False)))
            if path.is_symlink() or not path.is_file():
                raise RuntimeError("账本必须为普通文件")
            self.db = sqlite3.connect(path.resolve().as_uri() + "?mode=rw", uri=True, check_same_thread=False)
            self.db.execute("PRAGMA synchronous=FULL")
            self.db.execute("PRAGMA secure_delete=ON")
            self.current = verify(self.db, owner)
            if marker.exists():
                marker.unlink()
                sync_folder(folder)
        except BaseException:
            self.close()
            raise

    def read(self):
        return json.loads(self.db.execute("SELECT payload FROM workspace WHERE id=1").fetchone()[0])

    def save(self, data, actor, operation):
        try:
            payload = json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
            with self.db:
                if self.db.execute("UPDATE workspace SET payload=? WHERE id=1", (payload,)).rowcount != 1:
                    raise SaveError()
                self.db.execute("INSERT INTO audit(actor,operation) VALUES(?,?)", (actor, operation))
        except (ValueError, TypeError, sqlite3.Error, OSError) as exc:
            raise SaveError("存储失败，请刷新核对后再操作。") from exc

    def close(self):
        try:
            if self.db is not None:
                self.db.close()
        finally:
            self.lock.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("backup", "restore"))
    parser.add_argument("project", choices=SNAPSHOT_PROJECTS)
    parser.add_argument("filename", type=Path)
    parser.add_argument("--directory", type=Path, default=Path("/state"))
    args = parser.parse_args()
    try:
        (backup if args.command == "backup" else restore)(args.project, args.directory, args.filename)
    except (ValueError, RuntimeError, sqlite3.Error, OSError) as exc:
        parser.exit(1, f"操作失败：{exc}\n")
    print("账本及审计表已校验，操作完成")

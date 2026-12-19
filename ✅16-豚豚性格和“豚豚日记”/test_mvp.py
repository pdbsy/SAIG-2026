"""Run the web demo on an isolated, offline loopback service for acceptance."""
import argparse
import json
import os
import subprocess
from itertools import product
from pathlib import Path
from threading import Thread
from urllib.error import HTTPError
from urllib.request import ProxyHandler, Request, build_opener
from urllib.parse import urljoin

import server as application
from server import Handler, LocalServer, validate_selection
from unittest.mock import patch

ROOT = Path(__file__).resolve().parent
LOCAL = build_opener(ProxyHandler({}))
ENDINGS = {
    "agreed": ("已约定", "accept", ["self", "peer", "self"]),
    "pending": ("待回复", "pending", ["self", "peer"]),
    "declined": ("未约定", "decline", ["self", "peer", "peer"]),
    "umbrella": ("已约定", "confirm", ["self", "peer", "self"]),
}


class QuietHandler(Handler):
    def log_message(self, *args):
        pass


def json_request(base, path, data=None):
    request = Request(urljoin(base, path))
    if data is not None:
        request = Request(request.full_url, json.dumps(data).encode(),
                          {"Content-Type": "application/json"}, method="POST")
    with LOCAL.open(request, timeout=5) as response:
        return json.load(response)


def expect_error(base, data, expected):
    try:
        json_request(base, "/api/diary", data)
    except HTTPError as error:
        assert error.code == expected, error.code
        assert json.load(error).get("error")
    else:
        raise AssertionError("Invalid request accepted")


def verify_fact_variants(record, diary):
    status, final_key, speakers = ENDINGS[record]
    entries = diary["entries"]
    assert diary["status"] == status and diary["mode"] == "cloud"
    assert [event["speaker"] for event in diary["dialogue"]] == speakers
    assert [entry["sources"] for entry in entries] == [[], [1], [2], [1, 2] if record == "pending" else [3]]
    assert entries[-1]["key"] == final_key
    assert all(len(set(entry["options"])) == 2 for entry in entries)
    assert diary["selected"] == [0, 0, 0, 0]
    assert all(event["original"] == event["speech"] for event in diary["dialogue"] if event["speaker"] == "peer")
    for _, first, second, last in product(*(entry["options"] for entry in entries)):
        assert "{peer}" in second
        if record == "umbrella":
            assert all(word in first for word in ("16:00", "图书馆门口", "伞"))
            assert "16:30" in second and "16:30" in last and "尚未取伞" in diary["result"]
            continue
        assert "3 分" in first and "一张星星贴纸" in first and "4 分" in second
        assert "未发生积分扣减" in diary["disclaimer"]
        if record == "pending":
            assert "尚未答复" in diary["result"]
            assert any(word in last for word in ("没答复", "没回", "还没", "未回复", "未答复"))
        elif record == "declined":
            assert "{peer}" in last and any(word in last for word in ("不换", "拒绝", "婉拒"))
            assert "拒绝" in diary["result"]
        else:
            assert "4 分" in last and "还没交换" in diary["result"]


def run_http(base):
    config = json_request(base, "/api/bootstrap")
    assert config["cloudEnabled"] is False
    assert set(config["records"]) == set(ENDINGS)
    assert set(config["personas"]) == {"bright", "gentle", "precise"}
    for record in ENDINGS:
        variants = []
        for persona in config["personas"]:
            data = {"recordId": record, "persona": persona}
            diary = json_request(base, "/api/diary", data)
            assert (diary["recordId"], diary["persona"]) == (record, persona)
            verify_fact_variants(record, diary)
            variants.append(diary)
        assert len({diary["result"] for diary in variants}) == 1
        assert len({tuple(event["original"] for event in diary["dialogue"]) for diary in variants}) == 1
        assert len({diary["dialogue"][0]["speech"] for diary in variants}) == 3
        for index in range(4):
            assert len({diary["entries"][index]["options"][0] for diary in variants}) == 3
    expect_error(base, {"recordId": "invented", "persona": "bright"}, 400)
    expect_error(base, {"recordId": "agreed", "persona": "missing"}, 400)
    expect_error(base, {"recordId": "pending", "persona": "bright", "status": "已约定"}, 400)
    expect_error(base, {"recordId": "agreed", "persona": ["bright"]}, 400)
    expect_error(base, {"recordId": "agreed", "persona": "bright", "mode": "demo"}, 400)
    paths = ("/", "/style.css", "/app.js", "/avatar.svg", "/meadow.svg", "/share.js", "/guide",
             "/appearance.css", "/appearance.js", "/af-rule.svg", "/af-frame.svg", "/af-crayon-hand.woff2")
    for path in paths:
        with LOCAL.open(urljoin(base, path), timeout=5) as response:
            assert response.status == 200 and len(response.read()) > 100
    assert validate_selection('{"selected":[0,1,1,0]}', 4) == [0, 1, 1, 0]
    for invalid in ({}, {"selected":[1]}, {"selected":[0,1,0,True]}, {"selected":[0,1,0,2]},
                    {"selected":[0,1,0,1], "order":"new"}):
        try:
            validate_selection(json.dumps(invalid), 4)
        except ValueError:
            continue
        raise AssertionError("Untrusted content accepted")
    print(f"PASS: 12 diaries, 192 wording combinations, 5 bad requests, {len(paths)} assets, 6 offline model-format checks.", flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--browser", action="store_true", help="Run isolated Chrome via Playwright")
    parser.add_argument("--port", type=int, default=0)
    args = parser.parse_args()
    for name in ("SAIG16_API_KEY", "SAIG_API_KEY"):
        os.environ.pop(name, None)
    server = LocalServer(("127.0.0.1", args.port), QuietHandler)
    worker = Thread(target=server.serve_forever, daemon=True)
    worker.start()
    base = f"http://127.0.0.1:{server.server_port}/"
    print("Temporary test server", base, flush=True)
    try:
        expect_error(base, {"recordId": "agreed", "persona": "bright"}, 503)
        with patch.object(application, "choose_cloud_copy", side_effect=lambda diary: {**diary, "mode": "cloud"}):
            run_http(base)
            if args.browser:
                safe_env = {key: os.environ[key] for key in ("HOME","PATH","TMPDIR","LANG","NODE_PATH","USER") if key in os.environ}
                subprocess.run(["node", "tests/browser.mjs", base], check=True, cwd=ROOT, env=safe_env)
    finally:
        server.shutdown()
        server.server_close()
        worker.join()


if __name__ == "__main__":
    main()

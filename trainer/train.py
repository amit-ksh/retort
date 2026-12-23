"""Asks Retort for a training run, trains it on this machine, and reports the scores.

Set RETORT_URL and RETORT_KEY (a trainer key), then run: python trainer/train.py
Add --once to stop after one run. The weights stay on this machine unless you add
--share, which sends the small trained part to Retort so it can be hosted.
"""

import json
import os
import sys
import threading
import time
import traceback
import urllib.error
import urllib.request
import zipfile
from pathlib import Path

from scoring import score

OUT = Path(__file__).parent / "out"


class Stopped(Exception):
    """Retort cancelled the run or gave it to another trainer."""


class Retort:
    def __init__(self, url, key):
        self.url, self.key = url.rstrip("/"), key

    def post(self, path, body):
        request = urllib.request.Request(
            f"{self.url}/v1/jobs/{path}",
            json.dumps(body).encode(),
            {"Authorization": f"Bearer {self.key}", "Content-Type": "application/json"},
        )
        for wait in (2, 5, 15, 30, None):
            try:
                with urllib.request.urlopen(request, timeout=60) as response:
                    return json.loads(response.read() or "null")
            except urllib.error.HTTPError as error:
                if error.code == 410:
                    raise Stopped from None
                if (error.code != 429 and error.code < 500) or wait is None:
                    raise SystemExit(f"Retort refused {path}: {error.code} {error.read().decode(errors='replace')}")
            except (urllib.error.URLError, TimeoutError):
                if wait is None:
                    raise
            time.sleep(wait)


def batches(answers, size=100_000):
    """Splits answers so that each request stays under Retort's 128 KB."""
    batch, used = [], 0
    for answer in answers:
        length = len(json.dumps(answer))
        if batch and (used + length > size or len(batch) == 25):
            yield batch
            batch, used = [], 0
        batch.append(answer)
        used += length
    if batch:
        yield batch


def share(retort, held, out):
    """Sends the adapter: the part that was trained, without the base model."""
    parcel = out / "adapter.zip"
    with zipfile.ZipFile(parcel, "w") as z:
        for name in ("adapter_config.json", "adapter_model.safetensors"):
            z.write(out / name, name)
    url = retort.post("upload", held)["url"]
    request = urllib.request.Request(url, parcel.read_bytes(), {"Content-Type": "application/zip"})
    with urllib.request.urlopen(request, timeout=600) as response:
        return json.loads(response.read())["storageId"]


def run_job(retort, job, learn):
    held = {"run": job["run"], "attempt": job["attempt"]}
    rows, cursor = [], None
    while True:
        page = retort.post("examples", {**held, "cursor": cursor})
        rows += page["examples"]
        cursor = page["cursor"]
        if cursor is None:
            break
    train = [r for r in rows if not r["test"]]
    tests = [r for r in rows if r["test"]]
    print(f"{job['run']}: {len(train)} to learn from, {len(tests)} to test on", flush=True)

    # Loading a model can take minutes, so a thread tells Retort we are alive.
    at = {"step": 0, "steps": 0}
    over, stopped = threading.Event(), threading.Event()

    def heartbeat():
        while not over.wait(5):
            try:
                retort.post("progress", {**held, **at})
            except Stopped:
                stopped.set()
                return
            except (Exception, SystemExit) as error:
                print(f"Could not report progress: {error}", flush=True)

    def check():
        if stopped.is_set():
            raise Stopped

    out = OUT / job["run"] / str(job["attempt"])
    out.mkdir(parents=True, exist_ok=True)
    beat = threading.Thread(target=heartbeat, daemon=True)
    beat.start()
    try:
        before, after, weights = learn(job, train, tests, out, lambda step, steps: at.update(step=step, steps=steps), check)
    except Stopped:
        raise
    except Exception as error:
        traceback.print_exc()
        retort.post("fail", {**held, "error": f"{type(error).__name__}: {error}"[:2000]})
        return
    finally:
        over.set()
        beat.join()

    approved = [t["chosen"] for t in tests]
    scores = {
        "rented": score(job["compare"], [t["original"] for t in tests], approved),
        "owned": score(job["compare"], after, approved),
        "untrained": score(job["compare"], before, approved),
    }
    # Every answer is kept next to the weights, so a score can be checked by hand.
    (out / "answers.json").write_text(
        json.dumps(
            [
                {"prompt": t["prompt"], "approved": t["chosen"], "rented": t["original"], "before": b, "after": a}
                for t, b, a in zip(tests, before, after, strict=True)
            ],
            indent=2,
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    # Retort keeps the answers too, so a customer's own check can score them later.
    for batch in batches([{"id": t["id"], "owned": a[:32_000]} for t, a in zip(tests, after, strict=True)]):
        retort.post("answers", {**held, "answers": batch})
    if "--share" in sys.argv:
        scores["adapter"] = share(retort, held, out)
    retort.post("finish", {**held, **scores, "weights": f"{out.relative_to(OUT).as_posix()} sha256:{weights}"})
    print(f"{job['run']}: " + ", ".join(f"{k} {v:.1%}" for k, v in scores.items()), flush=True)


def main(learn=None):
    url, key = os.environ.get("RETORT_URL"), os.environ.get("RETORT_KEY")
    if not url or not key:
        raise SystemExit("Set RETORT_URL and RETORT_KEY. The Connect page shows both.")
    if learn is None:
        from learn import learn
    retort = Retort(url, key)
    print("Waiting for a run. Press Ctrl+C to stop.", flush=True)
    while True:
        job = retort.post("claim", {})
        if job:
            try:
                run_job(retort, job, learn)
            except Stopped:
                print(f"{job['run']}: stopped by Retort", flush=True)
            if "--once" in sys.argv:
                return
        else:
            time.sleep(10)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass

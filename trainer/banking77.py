"""Fills a workspace with real questions, to try training on.

Banking77 (PolyAI, CC BY 4.0) holds questions customers asked a bank, each filed
under a topic by a person. This takes 500 questions on 12 card topics, asks the
untrained model to file them, and sends Retort its answers and then the person's.

Set RETORT_URL and RETORT_APP_KEY, then: python trainer/banking77.py <folder with train.parquet>
"""

import json
import os
import random
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

from datasets import load_dataset

from learn import ask, as_prompt, load

MODEL = "Qwen/Qwen3-0.6B"
COUNT = 500
TOPICS = [
    "card_arrival",
    "card_delivery_estimate",
    "lost_or_stolen_card",
    "card_not_working",
    "card_swallowed",
    "contactless_not_working",
    "pin_blocked",
    "change_pin",
    "declined_card_payment",
    "card_payment_fee_charged",
    "transaction_charged_twice",
    "Refund_not_showing_up",
]


def words(topic):
    return topic.replace("_", " ").lower()


def question(text):
    topics = ", ".join(words(t) for t in TOPICS)
    return f"File this bank customer's message under one topic. Topics: {topics}. Reply with the topic only.\n\nMessage: {text.strip()}"


def post(path, body):
    request = urllib.request.Request(
        f"{os.environ['RETORT_URL'].rstrip('/')}/v1/{path}",
        json.dumps(body).encode(),
        {"Authorization": f"Bearer {os.environ['RETORT_APP_KEY']}", "Content-Type": "application/json"},
    )
    while True:
        try:
            with urllib.request.urlopen(request, timeout=60):
                return
        except urllib.error.HTTPError as error:
            if error.code not in (429, 503):
                raise SystemExit(f"Retort refused {path}: {error.code} {error.read().decode(errors='replace')}")
            time.sleep(5)


def main():
    folder = Path(sys.argv[1])
    rows = load_dataset("parquet", data_files=str(folder / "train.parquet"), split="train", cache_dir=str(folder / "cache"))
    names = rows.features["label"].names
    rows = [(r["text"], names[r["label"]]) for r in rows if names[r["label"]] in TOPICS]
    random.Random(7).shuffle(rows)
    rows = rows[:COUNT]

    tokenizer, model, _ = load(MODEL)
    prompts = [question(text) for text, _ in rows]
    began = time.time()
    answers = ask(model, tokenizer, [as_prompt(tokenizer, p) for p in prompts], lambda: None)
    each = (time.time() - began) / len(rows) * 1000
    for i, (prompt, answer, (_, topic)) in enumerate(zip(prompts, answers, rows, strict=True)):
        trace = f"banking77-{i:03}"
        body = {"id": trace, "workflow": "bank-questions", "model": MODEL, "input": prompt}
        post("traces", {**body, "output": answer or "(no answer)", "latencyMs": round(each)})
        post("overrides", {"id": trace, "correction": words(topic)})
    right = sum(a == words(t) for a, (_, t) in zip(answers, rows, strict=True))
    print(f"Sent {len(rows)} questions. The untrained model filed {right} the way a person did.")


if __name__ == "__main__":
    main()

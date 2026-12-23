"""How an answer is compared with the approved one. Scores run from 0 to 1."""

import json
import re


def _plain(text):
    return " ".join(text.split()).casefold()


def _sentence(text):
    return _plain(re.split(r"(?<=[.!?])\s|\n", text.strip(), maxsplit=1)[0]).rstrip(".!?")


def _fields(answer, approved):
    try:
        got, want = json.loads(answer), json.loads(approved)
    except ValueError:
        return 0.0
    if not (isinstance(got, dict) and isinstance(want, dict)):
        return float(got == want)
    # Invented fields count against it as much as missing ones.
    keys = got.keys() | want.keys()
    return sum(k in got and k in want and got[k] == want[k] for k in keys) / len(keys) if keys else 1.0


COMPARE = {
    "whole": lambda a, b: float(_plain(a) == _plain(b)),
    "sentence": lambda a, b: float(_sentence(a) == _sentence(b)),
    "json": _fields,
}


def score(compare, answers, approved):
    check = COMPARE[compare]
    return sum(check(a, b) for a, b in zip(answers, approved, strict=True)) / len(approved)

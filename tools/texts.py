#!/usr/bin/env python3
# Copyright 2026 Eugeniusz-Gienek
# SPDX-License-Identifier: GPL-3.0-or-later
"""Checks the texts: every language has all of them, with the same places for values, and the code uses no others."""
import json
import re
import sys
from pathlib import Path

SRC = Path(__file__).resolve().parent.parent / "src"
texts = {p.parent.name: json.loads(p.read_text("utf-8")) for p in sorted(SRC.glob("_locales/*/messages.json"))}
wrong = []
english = texts["en"]
for language, messages in texts.items():
    wrong += ["%s: %s %s" % (language, "missing" if k in english else "extra", k)
              for k in sorted(set(english) ^ set(messages))]
    for key in set(english) & set(messages):
        places = [sorted(set(re.findall(r"\$\d", m[key]["message"]))) for m in (english, messages)]
        if places[0] != places[1]:
            wrong.append("%s: %s has %s, not %s" % (language, key, places[1], places[0]))
code = "\n".join(p.read_text("utf-8") for p in SRC.iterdir() if p.suffix in (".js", ".html", ".json"))
used = set(re.findall(r'(?:text|button)\(\s*"(\w+)"', code)) | set(re.findall(r'data-(?:text|title)="(\w+)"', code)) \
    | set(re.findall(r"__MSG_(\w+)__", code)) | set(re.findall(r'\? "(\w+)" : "(?:\w+)"', code)) \
    | set(re.findall(r'\? "(?:\w+)" : "(\w+)"', code))
wrong += ["unused: " + k for k in sorted(english) if k not in used and not re.match(r"(trouble|fix|step)_", k)
          and not re.search(r'"%s"' % k, code)]
wrong += ["not there: " + k for k in sorted(set(re.findall(r'text\(\s*"(\w+)"[,)]', code))
                                            | set(re.findall(r'data-text="(\w+)"', code)))
          if k not in english and not k.endswith("_")]
print("\n".join(wrong) or "%d texts in %s" % (len(english), ", ".join(texts)))
sys.exit(bool(wrong))

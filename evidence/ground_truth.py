#!/usr/bin/env python3
"""Builds the answer key for the back-test: the product names in the first column of each
comparison table on a pinned revision of a Wikipedia "Comparison of ... software" page.

Usage: python3 evidence/ground_truth.py --split build   # building slice only (the default)
       python3 evidence/ground_truth.py --split test    # test slice: only for the one final run
Pages are CC BY-SA 4.0. Revisions are pinned in evidence/categories.json, so reruns read the same text."""
import html, json, re, sys, time, urllib.parse, urllib.request
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parent
UA = "crible-backtest/0.1 (one-off research script; reads 10 pinned revisions)"


class FirstColumn(HTMLParser):
    """Collects the text of the first cell (th or td) in each body row of every wikitable."""
    def __init__(self):
        super().__init__()
        self.depth = 0          # nesting depth of wikitables
        self.in_row = False
        self.cell_idx = -1
        self.cell_text = None
        self.names = []
        self.skip = 0           # inside <sup> footnotes or hidden spans

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "table":
            if "wikitable" in (a.get("class") or "") or self.depth:
                self.depth += 1
        if not self.depth:
            return
        if tag == "tr":
            self.in_row, self.cell_idx = True, -1
        elif tag in ("td", "th") and self.in_row and self.depth == 1:
            self.cell_idx += 1
            if self.cell_idx == 0:
                self.cell_text = []
                self.first_is_header_row = tag == "th" and "scope" not in a and a.get("rowspan") is None
                self.colspan = int(a.get("colspan", "1") or 1)
        elif tag in ("sup", "style") or "display:none" in (a.get("style") or ""):
            self.skip += 1

    def handle_endtag(self, tag):
        if not self.depth:
            return
        if tag in ("sup", "style") and self.skip:
            self.skip -= 1
        elif tag in ("td", "th") and self.cell_idx == 0 and self.cell_text is not None and self.depth == 1:
            text = re.sub(r"\s+", " ", "".join(self.cell_text)).strip()
            if text and self.colspan == 1:
                self.names.append(text)
            self.cell_text = None
        elif tag == "tr":
            self.in_row = False
        elif tag == "table":
            self.depth -= 1

    def handle_data(self, data):
        if self.cell_text is not None and not self.skip:
            self.cell_text.append(data)


HEADER_WORDS = {"name", "software", "product", "application", "program", "title", "system", "client", "service", "vendor"}


LEGAL = {"inc", "ltd", "llc", "gmbh", "corp", "corporation", "co", "sa", "ag", "plc"}
DROP = {"software", "app", "online"}


def norm(name: str) -> str:
    """The matcher fixed in EVAL_PLAN.md: lower-case, no punctuation, no legal suffixes, no 'software', 'app', 'online'."""
    words = re.sub(r"[^a-z0-9 ]+", " ", name.lower()).split()
    return " ".join(w for w in words if w not in LEGAL and w not in DROP)


def names_from_html(page_html: str) -> list:
    p = FirstColumn()
    p.feed(page_html)
    out, seen = [], set()
    for n in p.names:
        n = html.unescape(n).strip(" *†‡")
        if len(n) < 2 or len(n) > 60 or n.lower() in HEADER_WORDS:
            continue
        if re.fullmatch(r"(?i)\w+ software", n):  # a section header row such as "Wiki software"
            continue
        key = norm(n)
        if key not in seen:
            seen.add(key)
            out.append(n)
    return out


def fetch(title: str, oldid: int) -> str:
    q = urllib.parse.urlencode({"action": "parse", "oldid": oldid, "prop": "text", "format": "json", "formatversion": 2})
    req = urllib.request.Request(f"https://en.wikipedia.org/w/api.php?{q}", headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=60) as r:
        d = json.load(r)
    if "error" in d:
        raise RuntimeError(f"{title} {oldid}: {d['error']}")
    return d["parse"]["text"]


def main():
    split = sys.argv[sys.argv.index("--split") + 1] if "--split" in sys.argv else "build"
    cats = [c for c in json.loads((ROOT / "categories.json").read_text())["categories"] if split == "all" or c["split"] == split]
    for c in cats:
        out = ROOT / "data" / f"{c['slug']}.json"
        raw = ROOT / "data" / f"{c['slug']}.html"
        if not raw.exists():
            raw.write_text(fetch(c["wikipedia_title"], c["oldid"]))
            time.sleep(2)
        names = names_from_html(raw.read_text())
        out.write_text(json.dumps({"slug": c["slug"], "title": c["wikipedia_title"], "oldid": c["oldid"], "licence": "CC BY-SA 4.0",
                                   "n": len(names), "names": names}, indent=1, ensure_ascii=False))
        print(f"{c['slug']:<22} {c['split']:<9} {len(names):>3} names  e.g. {', '.join(names[:5])}")


if __name__ == "__main__":
    sys.exit(main())

#!/usr/bin/env python3
"""
Lexio - Data Preparation Script
================================
Converts the raw dictionary dump (dump_by_word.json from the
english-dictionary GitHub release) into website-ready files:

  frontend/data/wordlist.json   -> sorted list of all words (for autocomplete)
  frontend/data/ranges.json     -> shard index: [ {first, last, file}, ... ]
  frontend/data/shards/s-N.json -> compact dictionary entries {word: entry}
  frontend/data/meta.json       -> generation metadata

The Cloudflare Worker uses ranges.json + shards to answer lookup requests,
and the frontend uses wordlist.json for search suggestions.

Usage:
  python3 scripts/prepare-data.py --input dump_by_word.json

Download the input file from:
  https://github.com/CyberGen49/english-dictionary/releases/download/1.0.0/dump_by_word.json
"""

import argparse
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_OUT = REPO_ROOT / "frontend" / "data"
DEFAULT_SHARD_SIZE = 420


def clean_str(value):
    """Return a cleaned string or None."""
    if value is None:
        return None
    text = str(value).strip()
    return text if text else None


def clean_list(values):
    """Return a de-duplicated, cleaned, non-empty list of strings."""
    out = []
    seen = set()
    for value in values or []:
        text = clean_str(value)
        if not text or text.lower() in seen:
            continue
        seen.add(text.lower())
        out.append(text)
    return out


def compact_entry(raw):
    """Convert a raw dump entry into the compact site format (or None)."""
    phonetics = clean_list(raw.get("phonetics"))

    meanings = []
    for meaning in raw.get("meanings") or []:
        definition = clean_str(meaning.get("definition"))
        if not definition:
            continue
        meanings.append(
            {
                "part_of_speech": clean_str(meaning.get("part_of_speech")),
                "definition": definition,
                "example": clean_str(meaning.get("example")),
            }
        )

    related = raw.get("related") or {}
    entry = {
        "phonetics": phonetics,
        "meanings": meanings,
        "related": {
            "synonyms": clean_list(related.get("synonyms")),
            "antonyms": clean_list(related.get("antonyms")),
        },
        "audio": clean_list(raw.get("audio")),
    }

    if not entry["phonetics"] and not entry["meanings"]:
        return None  # nothing useful to show
    return entry


def normalize_word(word):
    return re.sub(r"\s+", " ", str(word)).strip().lower()


def main():
    parser = argparse.ArgumentParser(description="Prepare Lexio dictionary data")
    parser.add_argument(
        "--input",
        default="dump_by_word.json",
        help="Path to dump_by_word.json from the english-dictionary release",
    )
    parser.add_argument("--out", default=str(DEFAULT_OUT), help="Output data directory")
    parser.add_argument(
        "--shard-size", type=int, default=DEFAULT_SHARD_SIZE, help="Words per shard"
    )
    args = parser.parse_args()

    input_path = Path(args.input)
    out_dir = Path(args.out)
    shards_dir = out_dir / "shards"

    if not input_path.exists():
        sys.exit(f"Input file not found: {input_path}")

    print(f"Loading {input_path} ...")
    with input_path.open(encoding="utf-8") as fh:
        raw_data = json.load(fh)
    print(f"  raw entries: {len(raw_data)}")

    # Normalize keys and compact entries
    words = {}
    odd_keys = 0
    for raw_word, raw_entry in raw_data.items():
        word = normalize_word(raw_word)
        if not word:
            continue
        if word != str(raw_word).strip():
            odd_keys += 1
        entry = compact_entry(raw_entry)
        if entry is None:
            continue
        if word in words:
            # keep the richer entry
            if len(entry["meanings"]) <= len(words[word]["meanings"]):
                continue
        words[word] = entry

    print(f"  usable entries: {len(words)} (skipped {odd_keys} oddly-cased keys)")

    sorted_words = sorted(words)
    shard_size = max(50, args.shard_size)
    shard_count = (len(sorted_words) + shard_size - 1) // shard_size

    # Wipe previous shards so stale files never linger
    shards_dir.mkdir(parents=True, exist_ok=True)
    for old in shards_dir.glob("s-*.json"):
        old.unlink()

    ranges = []
    total_bytes = 0
    for index in range(shard_count):
        chunk = sorted_words[index * shard_size : (index + 1) * shard_size]
        payload = {word: words[word] for word in chunk}
        filename = f"s-{index:03d}.json"
        shard_path = shards_dir / filename
        with shard_path.open("w", encoding="utf-8") as fh:
            json.dump(payload, fh, ensure_ascii=False, separators=(",", ":"))
        size = shard_path.stat().st_size
        total_bytes += size
        ranges.append(
            {"first": chunk[0], "last": chunk[-1], "file": f"shards/{filename}"}
        )

    with (out_dir / "ranges.json").open("w", encoding="utf-8") as fh:
        json.dump(ranges, fh, ensure_ascii=False, separators=(",", ":"))

    with (out_dir / "wordlist.json").open("w", encoding="utf-8") as fh:
        json.dump(sorted_words, fh, ensure_ascii=False, separators=(",", ":"))

    meta = {
        "generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "totalWords": len(sorted_words),
        "shards": shard_count,
        "shardSize": shard_size,
        "source": "https://github.com/CyberGen49/english-dictionary (Free Dictionary API dump)",
    }
    with (out_dir / "meta.json").open("w", encoding="utf-8") as fh:
        json.dump(meta, fh, ensure_ascii=False, indent=2)

    print(f"Output written to {out_dir}")
    print(f"  shards: {shard_count} files, ~{total_bytes // 1024 // shard_count} KB avg")
    print(f"  ranges.json + wordlist.json + meta.json")
    print(f"  total words: {len(sorted_words)}")


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""ApexQuant — 구루 데이터 '보유 종목 변경' 판정 (2026-12-17).

`guru-sync.yml` 이 매일 07:00 KST 에 SEC 공시를 다시 받아 `src/data/gurus13f.generated.json`
과 `src/data/form4.generated.json` 을 새로 쓴다. 그런데 시세(price·premiumPct·estAvg·13F 수익률)와
`generatedAt` 은 **매일 바뀐다** — 그대로 커밋하면 하루에 한 번씩 APK 재빌드가 돌아간다.
그래서 커밋 여부는 '공시 사실이 바뀌었나'(보유 종목·주식 수·금액·분기·13D/Form 4 거래)로만 정한다.

사용법
  python3 scripts/sec/holdings_changed.py [--base HEAD]

  · 지금 작업 트리 vs git 의 base 버전을 비교한다.
  · 보유(공시) 내용이 달라졌으면 exit 0, 같으면 exit 1.
  · 파일이 없거나 git 에서 읽지 못하면 '바뀐 것'으로 본다(안전한 쪽 — 커밋해서 사람이 본다).
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
FILES = [
    os.path.join("src", "data", "gurus13f.generated.json"),
    os.path.join("src", "data", "form4.generated.json"),
]

# 시세·생성시각처럼 매일 흔들리는 값 — 커밋 판정에서 뺀다.
ROOT_DROP = {"generatedAt", "warnings"}
GURU_DROP = {"return13f", "totalValueLabel", "rank", "dataNote"}
HOLDING_DROP = {"price", "premiumPct", "estAvg"}
FORM4_ROOT_DROP = {"totalValue", "totalValueLabel"}
FORM4_DROP = {"marketValue", "ownershipPct"}


def _clean(d: object, drop: set[str]) -> object:
    if isinstance(d, dict):
        return {k: v for k, v in d.items() if k not in drop}
    return d


def normalize(payload: dict) -> dict:
    """파일 하나를 '공시 사실'만 남긴 사전으로 바꾼다."""
    out = _clean(payload, ROOT_DROP)
    assert isinstance(out, dict)
    gurus = out.get("gurus")
    if isinstance(gurus, list):
        rows = []
        for g in gurus:
            if not isinstance(g, dict):
                rows.append(g)
                continue
            row = _clean(g, GURU_DROP)
            if isinstance(row, dict) and isinstance(row.get("holdings"), list):
                row["holdings"] = [_clean(h, HOLDING_DROP) for h in row["holdings"]]
                # soldOut 은 직전 분기 보유 — 공시 사실이라 남긴다(가격 필드 없음).
            rows.append(row)
        out["gurus"] = rows
    return out


def normalize_form4(payload: dict) -> dict:
    out = _clean(payload, ROOT_DROP)
    assert isinstance(out, dict)
    gurus = out.get("gurus")
    if isinstance(gurus, list):
        rows = []
        for g in gurus:
            if not isinstance(g, dict):
                rows.append(g)
                continue
            row = _clean(g, FORM4_ROOT_DROP)
            if isinstance(row, dict) and isinstance(row.get("form4"), dict):
                row["form4"] = _clean(row["form4"], FORM4_DROP)
            rows.append(row)
        out["gurus"] = rows
    return out


def read_worktree(path: str) -> dict | None:
    try:
        with open(os.path.join(ROOT, path), encoding="utf-8") as f:
            return json.load(f)
    except (OSError, json.JSONDecodeError):
        return None


def read_git(path: str, base: str) -> dict | None:
    try:
        raw = subprocess.run(
            ["git", "show", f"{base}:{path}"],
            cwd=ROOT,
            check=True,
            capture_output=True,
            text=True,
        ).stdout
        return json.loads(raw)
    except (subprocess.CalledProcessError, json.JSONDecodeError):
        return None


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="HEAD", help="비교할 git 버전(기본 HEAD)")
    args = ap.parse_args()

    changed: list[str] = []
    for path in FILES:
        now = read_worktree(path)
        old = read_git(path, args.base)
        if now is None:
            print(f"!! {path} 를 읽지 못했습니다 — 바뀐 것으로 처리합니다.", file=sys.stderr)
            changed.append(path)
            continue
        if old is None:
            print(f"· {path}: git 에 이전 버전이 없습니다 — 바뀐 것으로 처리합니다.")
            changed.append(path)
            continue
        norm = normalize_form4(now) if path.endswith("form4.generated.json") else normalize(now)
        old_norm = normalize_form4(old) if path.endswith("form4.generated.json") else normalize(old)
        same = json.dumps(norm, ensure_ascii=False, sort_keys=True) == json.dumps(
            old_norm, ensure_ascii=False, sort_keys=True
        )
        print(f"· {path}: {'변경 없음(시세·생성시각만 다름)' if same else '공시 내용 변경'}")
        if not same:
            changed.append(path)

    if changed:
        print("HOLDINGS_CHANGED=1")
        print(f"  → 커밋 대상: {', '.join(changed)}")
        return 0
    print("HOLDINGS_CHANGED=0")
    return 1


if __name__ == "__main__":
    sys.exit(main())

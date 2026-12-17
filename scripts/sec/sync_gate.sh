#!/usr/bin/env bash
# guru-sync 게이트 (2026-12-17)
#
# SEC 공시를 다시 받은 뒤, **커밋할지**를 정한다.
#  · 시세(price·premiumPct·estAvg·13F 수익률)와 generatedAt 은 매일 바뀐다 — 그건 커밋하지 않는다.
#  · 실제 보유(종목·주식 수·금액·분기·13D/Form 4 거래)가 바뀐 날에만 changed=1.
#  · 바뀐 게 없으면 작업 트리를 되돌려 커밋도, 그로 인한 APK 재빌드도 만들지 않는다.
#
# 쓰는 곳: .github/workflows/guru-sync.yml 의 Gate 스텝
set -u

OUT="${GITHUB_OUTPUT:-/dev/null}"
DATA_FILES=(src/data/gurus13f.generated.json src/data/form4.generated.json)

if python3 scripts/sec/holdings_changed.py; then
  echo "changed=1" >> "$OUT"
  exit 0
fi

echo "changed=0" >> "$OUT"
git checkout -- "${DATA_FILES[@]}" 2>/dev/null || true
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  {
    echo "### 보유 종목 변경 없음 — 커밋하지 않았습니다"
    echo ""
    echo "시세·generatedAt 만 달라졌습니다. 데이터를 되돌려 APK 재빌드를 만들지 않았습니다."
  } >> "$GITHUB_STEP_SUMMARY"
fi
exit 0

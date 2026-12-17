#!/usr/bin/env bash
# guru-sync 커밋 (2026-12-17)
#
# Gate 가 changed=1 일 때만 불린다. 앱이 읽는 데이터와 백테스트를 한 커밋으로 올린다.
# 쓰는 곳: .github/workflows/guru-sync.yml 의 Commit 스텝
set -eu

FILES=(
  src/data/gurus13f.generated.json
  src/data/form4.generated.json
  src/data/guruBacktests.generated.json
)

if git diff --quiet -- "${FILES[@]}"; then
  echo "no data change"
  exit 0
fi

git config user.name "apexquant-bot"
git config user.email "baebae-creator@users.noreply.github.com"
git add "${FILES[@]}"
git commit -m "구루 공시 갱신 (SEC EDGAR · $(date -u +%Y-%m-%d))"
git push origin HEAD:main

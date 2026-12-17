#!/usr/bin/env python3
"""ApexQuant — SEC EDGAR Form 4(내부자 매매) 수집 (2026-12-17 이식).

구루픽(gurufollow) `scripts/fetch_sec_form4.py` 를 ApexQuant 경로에 맞춘 것 —
앱이 읽는 `src/data/form4.generated.json` 을 만든다.

13F 펀드가 없는 초거대 기업가(일론 머스크·마크 저커버그·제프 베이조스·팀 쿡 등)의
개인 내부자 공시를 SEC EDGAR 에서 직접 받아 `app/src/data/form4_gurus.json` 을 만든다.
가짜 거래는 만들지 않는다. Form 4 가 없는 사람은 결과에서 빠지고 warnings 에 남는다.

사용법
  python3 scripts/fetch_sec_form4.py
  python3 scripts/fetch_sec_form4.py --limit 12     # 사람당 Form 4 최대 개수
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fetch_sec_13f import CACHE, USER_AGENT, _fetch, sec_json  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "src", "data", "form4.generated.json")

INSIDERS = [
    dict(id="musk", ko="일론 머스크", en="Elon Musk", cik="0001494730", ticker="TSLA",
         role="Tesla CEO", note="일론 머스크는 13F 펀드가 없어 개인 내부자 공시(Form 4)로만 보여 줍니다. 스페이스X 등 다른 발행사 공시도 함께 제출됩니다."),
    dict(id="zuckerberg", ko="마크 저커버그", en="Mark Zuckerberg", cik="0001548760", ticker="META",
         role="Meta CEO", note="메타 개인 내부자 공시입니다. 대부분 성과 보상·지분 변동입니다."),
    dict(id="bezos", ko="제프 베이조스", en="Jeff Bezos", cik="0001043298", ticker="AMZN",
         role="Amazon 창업자·이사회 의장", note="아마존 개인 내부자 공시입니다. 매도는 10b5-1 사전 계획에 따른 경우가 많습니다."),
    dict(id="cook", ko="팀 쿡", en="Tim Cook", cik="0001214156", ticker="AAPL",
         role="Apple CEO", note="애플 CEO 개인 내부자 공시입니다."),
    dict(id="nadella", ko="사티아 나델라", en="Satya Nadella", cik="0001513142", ticker="MSFT",
         role="Microsoft CEO", note="마이크로소프트 CEO 개인 내부자 공시입니다."),
    dict(id="ellison", ko="래리 엘리슨", en="Larry Ellison", cik="0000901999", ticker="ORCL",
         role="Oracle 창업자·CTO", note="오라클 창업자 개인 내부자 공시입니다."),
    dict(id="saylor", ko="마이클 세일러", en="Michael Saylor", cik="0001079782", ticker="MSTR",
         role="Strategy 창업자·의장", note="마이크로스트래티지(Strategy) 의장의 개인 내부자 공시입니다."),
    dict(id="jensen", ko="젠슨 황", en="Jensen Huang", cik="0001197649", ticker="NVDA",
         role="NVIDIA CEO", note="NVIDIA CEO 개인 내부자 공시입니다.", mergeInto="nvidia"),
    # ── 2026-12-17 추가: 주요 상장사 창업자·CEO·이사 (SEC CIK 검증) ─────────────
    dict(id="pichai", ko="순다르 피차이", en="Sundar Pichai", cik="0001534753", ticker="GOOGL",
         role="Alphabet CEO", note="알파벳 CEO 개인 내부자 공시입니다."),
    dict(id="jassy", ko="앤디 재시", en="Andy Jassy", cik="0001374545", ticker="AMZN",
         role="Amazon CEO", note="아마존 CEO 개인 내부자 공시입니다."),
    dict(id="su", ko="리사 수", en="Lisa Su", cik="0001405109", ticker="AMD",
         role="AMD CEO", note="AMD CEO 개인 내부자 공시입니다."),
    dict(id="hocktan", ko="훅 탄", en="Hock Tan", cik="0001211588", ticker="AVGO",
         role="Broadcom CEO", note="브로드컴 CEO 개인 내부자 공시입니다."),
    dict(id="lipbu", ko="립부 탄", en="Lip-Bu Tan", cik="0001008463", ticker="INTC",
         role="Intel CEO", note="인텔 CEO 개인 내부자 공시입니다."),
    dict(id="amon", ko="크리스티아노 아몬", en="Cristiano Amon", cik="0001559665", ticker="QCOM",
         role="Qualcomm CEO", note="퀄컴 CEO 개인 내부자 공시입니다."),
    dict(id="peters", ko="그렉 피터스", en="Greg Peters", cik="0001583109", ticker="NFLX",
         role="Netflix 공동 CEO", note="넷플릭스 공동 CEO 개인 내부자 공시입니다."),
    dict(id="benioff", ko="마크 베니오프", en="Marc Benioff", cik="0001294693", ticker="CRM",
         role="Salesforce CEO", note="세일즈포스 CEO 개인 내부자 공시입니다."),
    dict(id="catz", ko="사프라 캐츠", en="Safra Catz", cik="0001205005", ticker="ORCL",
         role="Oracle CEO", note="오라클 CEO 개인 내부자 공시입니다."),
    dict(id="dell", ko="마이클 델", en="Michael Dell", cik="0000908724", ticker="DELL",
         role="Dell CEO", note="델 테크놀로지 CEO 겸 창업자 개인 내부자 공시입니다."),
    dict(id="dimon", ko="제이미 다이먼", en="Jamie Dimon", cik="0001195345", ticker="JPM",
         role="JPMorgan CEO", note="JP모건 CEO 개인 내부자 공시입니다."),
    dict(id="moynihan", ko="브라이언 모이니핸", en="Brian Moynihan", cik="0001195071", ticker="BAC",
         role="Bank of America CEO", note="뱅크오브아메리카 CEO 개인 내부자 공시입니다."),
    dict(id="karp", ko="알렉스 카프", en="Alex Karp", cik="0001823951", ticker="PLTR",
         role="Palantir CEO", note="팔란티어 CEO 개인 내부자 공시입니다."),
    dict(id="armstrong", ko="브라이언 암스트롱", en="Brian Armstrong", cik="0001851492", ticker="COIN",
         role="Coinbase CEO", note="코인베이스 CEO 개인 내부자 공시입니다."),
    dict(id="spiegel", ko="에번 스피겔", en="Evan Spiegel", cik="0001699293", ticker="SNAP",
         role="Snap CEO", note="스냅 CEO 개인 내부자 공시입니다."),
    dict(id="chesky", ko="브라이언 체스키", en="Brian Chesky", cik="0001834152", ticker="ABNB",
         role="Airbnb CEO", note="에어비앤비 CEO 개인 내부자 공시입니다."),
    dict(id="khosrowshahi", ko="다라 코스로샤히", en="Dara Khosrowshahi", cik="0001184237", ticker="UBER",
         role="Uber CEO", note="우버 CEO 개인 내부자 공시입니다."),
    dict(id="xu", ko="토니 쉬", en="Tony Xu", cik="0001832617", ticker="DASH",
         role="DoorDash CEO", note="도어대시 CEO 개인 내부자 공시입니다."),
    dict(id="hastings", ko="리드 헤이스팅스", en="Reed Hastings", cik="0001033331", ticker="NFLX",
         role="Netflix 공동창업자·이사", note="넷플릭스 공동창업자·이사의 개인 내부자 공시입니다."),
    dict(id="iger", ko="밥 아이거", en="Bob Iger", cik="0001207394", ticker="DIS",
         role="Disney CEO", note="디즈니 CEO 개인 내부자 공시입니다."),
    dict(id="niccol", ko="브라이언 니콜", en="Brian Niccol", cik="0001628588", ticker="SBUX",
         role="Starbucks CEO", note="스타벅스 CEO 개인 내부자 공시입니다."),
    dict(id="barra", ko="메리 배라", en="Mary Barra", cik="0001492154", ticker="GM",
         role="General Motors CEO", note="제너럴모터스 CEO 개인 내부자 공시입니다."),
    dict(id="scaringe", ko="RJ 스커린지", en="RJ Scaringe", cik="0001891517", ticker="RIVN",
         role="Rivian CEO", note="리비안 CEO 개인 내부자 공시입니다."),
    dict(id="bancel", ko="스테판 방셀", en="Stéphane Bancel", cik="0001443340", ticker="MRNA",
         role="Moderna CEO", note="모더나 CEO 개인 내부자 공시입니다."),
    dict(id="bourla", ko="앨버트 불라", en="Albert Bourla", cik="0001595703", ticker="PFE",
         role="Pfizer CEO", note="화이자 CEO 개인 내부자 공시입니다."),
    dict(id="ricks", ko="데이비드 릭스", en="David Ricks", cik="0001538604", ticker="LLY",
         role="Eli Lilly CEO", note="일라이 릴리 CEO 개인 내부자 공시입니다."),
    dict(id="duato", ko="호아킨 두아토", en="Joaquin Duato", cik="0001673401", ticker="JNJ",
         role="Johnson & Johnson CEO", note="존슨앤드존슨 CEO 개인 내부자 공시입니다."),
    dict(id="boatwright", ko="스콧 보트라이트", en="Scott Boatwright", cik="0001716538", ticker="CMG",
         role="Chipotle CEO", note="치폴레 CEO 개인 내부자 공시입니다."),
    dict(id="hill", ko="엘리엇 힐", en="Elliott Hill", cik="0001371578", ticker="NKE",
         role="Nike CEO", note="나이키 CEO 개인 내부자 공시입니다."),
    dict(id="siebel", ko="톰 시벨", en="Thomas Siebel", cik="0001031530", ticker="AI",
         role="C3.ai CEO", note="C3.ai CEO 개인 내부자 공시입니다."),
    dict(id="fink", ko="래리 핑크", en="Larry Fink", cik="0001059245", ticker="BLK",
         role="BlackRock CEO", note="블랙록 CEO 개인 내부자 공시입니다."),
    dict(id="dorsey", ko="잭 도시", en="Jack Dorsey", cik="0001590945", ticker="XYZ",
         role="Block CEO", note="블록(구 스퀘어) CEO 개인 내부자 공시입니다."),
]

CODE_LABEL = {
    "P": "장내 매수",
    "S": "장내 매도",
    "A": "보상 지급",
    "M": "옵션 행사",
    "F": "세금 원천징수",
    "G": "증여",
    "C": "전환",
    "D": "처분",
    "J": "기타",
    "X": "옵션 행사",
    "I": "기타",
    "W": "상속",
    "E": "만기",
}

WARN = []


def _strip(tag: str) -> str:
    return tag.split("}")[-1]


def _text(node, path: str) -> str | None:
    cur = node
    for part in path.split("/"):
        cur = next((c for c in list(cur) if _strip(c.tag) == part), None)
        if cur is None:
            return None
    t = (cur.text or "").strip()
    return t or None


def _num(v: str | None) -> float | None:
    if not v:
        return None
    try:
        return float(v.replace(",", ""))
    except ValueError:
        return None


def parse_form4(raw: str) -> dict | None:
    try:
        root = ET.fromstring(raw)
    except ET.ParseError:
        return None
    doc_type = _text(root, "documentType")
    if doc_type not in ("4", "4/A"):
        return None
    issuer = _text(root, "issuer/issuerName") or ""
    ticker = (_text(root, "issuer/issuerTradingSymbol") or "").upper()
    owner = _text(root, "reportingOwner/reportingOwnerId/rptOwnerName") or ""
    rel = next((c for c in root if _strip(c.tag) == "reportingOwner"), None)
    title = ""
    director = ten = False
    if rel is not None:
        r2 = next((c for c in rel if _strip(c.tag) == "reportingOwnerRelationship"), None)
        if r2 is not None:
            title = _text(r2, "officerTitle") or ""
            director = (_text(r2, "isDirector") or "0") in ("1", "true")
            ten = (_text(r2, "isTenPercentOwner") or "0") in ("1", "true")
    relationship = title or ("이사" if director else "10% 대주주" if ten else "내부자")

    def parse_transactions(table_name: str, derivative: bool):
        table = next((c for c in root if _strip(c.tag) == table_name), None)
        out = []
        if table is None:
            return out
        for node in list(table):
            kind = _strip(node.tag)
            if kind not in ("nonDerivativeTransaction", "derivativeTransaction", "nonDerivativeHolding",
                            "derivativeHolding"):
                continue
            security = _text(node, "securityTitle/value") or ""
            code = _text(node, "transactionCoding/transactionCode") or ""
            date = _text(node, "transactionDate/value") or ""
            shares = _num(_text(node, "transactionAmounts/transactionShares/value"))
            price = _num(_text(node, "transactionAmounts/transactionPricePerShare/value"))
            ad = _text(node, "transactionAmounts/transactionAcquiredDisposedCode/value") or ""
            after = _num(_text(node, "postTransactionAmounts/sharesOwnedFollowingTransaction/value"))
            if kind.endswith("Holding"):
                out.append(dict(kind="holding", security=security, date=date, code="H", shares=shares,
                                price=None, disposed=False, after=after, derivative=derivative))
                continue
            disposed = ad == "D" or code in ("S", "F", "D", "G")
            out.append(dict(kind="transaction", security=security, date=date, code=code, shares=shares or 0,
                            price=price, disposed=disposed, after=after, derivative=derivative))
        return out

    txs = parse_transactions("nonDerivativeTable", False) + parse_transactions("derivativeTable", True)
    return dict(issuer=issuer, ticker=ticker, owner=owner, relationship=relationship, transactions=txs)


def latest_price(ticker: str) -> float | None:
    # 날짜별 캐시 — 자동 갱신 워크플로가 매일 최신 종가를 받도록 날짜를 키에 넣는다.
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    cache_path = os.path.join(CACHE, f"form4_prices_{today}.json")
    cache = json.load(open(cache_path)) if os.path.exists(cache_path) else {}
    if ticker in cache:
        return cache[ticker]
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{ticker}?range=1d&interval=1d"
    px = None
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=30) as r:
            d = json.loads(r.read())
        px = d["chart"]["result"][0]["meta"].get("regularMarketPrice")
    except Exception as e:  # noqa: BLE001
        WARN.append(f"Yahoo 가격 실패 {ticker}: {e}")
    if px is not None:
        cache[ticker] = px
        json.dump(cache, open(cache_path, "w"))
    return px


def filings_for(cik: str) -> list[dict]:
    try:
        d = sec_json(f"https://data.sec.gov/submissions/CIK{cik}.json")
    except RuntimeError:
        return []
    f = d["filings"]["recent"]
    out = []
    for i, form in enumerate(f["form"]):
        if form not in ("4", "4/A"):
            continue
        date = f["filingDate"][i]
        if date < "2023-06-01":  # 최근 3년 공시만(세일러처럼 오래 쉰 내부자 포함)
            continue
        out.append(dict(date=date, accession=f["accessionNumber"][i], form=form))
    return out


def build(g: dict, limit: int) -> dict | None:
    files = filings_for(g["cik"])
    if not files:
        WARN.append(f"{g['ko']}: 최근 Form 4 없음")
        return None

    parsed: list[dict] = []
    for f in files[: max(limit, 20)]:
        acc = f["accession"].replace("-", "")
        cik_int = str(int(g["cik"]))
        base = f"https://www.sec.gov/Archives/edgar/data/{cik_int}/{acc}/"
        try:
            idx = sec_json(base + "index.json")
        except RuntimeError:
            continue
        names = [it["name"] for it in idx["directory"]["item"] if it["name"].lower().endswith(".xml")]
        names = [n for n in names if not n.startswith("primary_doc")]
        raw = None
        for n in names:
            try:
                raw = _fetch(base + n)
            except RuntimeError:
                continue
            if "<ownershipDocument" in raw:
                break
            raw = None
        if not raw:
            continue
        p = parse_form4(raw)
        if not p:
            continue
        p["filed"] = f["date"]
        p["url"] = base + (names[0] if names else "")
        parsed.append(p)
        if len(parsed) >= limit:
            break

    if not parsed:
        WARN.append(f"{g['ko']}: Form 4 XML 을 읽지 못함")
        return None

    preferred = [p for p in parsed if p["ticker"] == g["ticker"].upper()]
    pool = preferred or parsed
    pool.sort(key=lambda p: p["filed"], reverse=True)
    chosen_ticker = pool[0]["ticker"]
    same = [p for p in parsed if p["ticker"] == chosen_ticker]
    same.sort(key=lambda p: p["filed"], reverse=True)

    txs = []
    for p in same:
        for t in p["transactions"]:
            if t["kind"] != "transaction":
                continue
            txs.append(
                dict(t, filed=p["filed"], issuer=p["issuer"], ticker=p["ticker"],
                     relationship=p["relationship"], url=p["url"])
            )
    txs.sort(key=lambda t: (t["date"] or "", t["filed"]), reverse=True)
    if not txs:
        WARN.append(f"{g['ko']}: {chosen_ticker} 거래 내역 없음")
        return None

    # 보유 주식 수: Form 4 의 '거래 후 잔량' 중 보통주(Class A/B 포함)만 고른다.
    # 옵션·RSU 같은 파생상품은 전체 지분이 아니므로 제외한다(래리 엘리슨처럼
    # 최근 공시가 RSU 뿐이면 0으로 두고 화면이 '—'로 표시한다).
    def is_common(sec: str) -> bool:
        t = (sec or "").lower()
        if any(bad in t for bad in ("option", "unit", "warrant", "note", "preferred")):
            return False
        return "common" in t or "class a" in t or "class b" in t

    shares_owned = None
    as_of = None
    for p in same:
        for t in p["transactions"]:
            if not is_common(t.get("security") or ""):
                continue
            if t.get("after") is None:
                continue
            if t["kind"] == "holding" and t["derivative"] is False:
                cand_date = p["filed"]
            else:
                cand_date = t["date"] or p["filed"]
            if shares_owned is None or t["after"] > shares_owned:
                shares_owned = t["after"]
                as_of = cand_date
    shares_owned = shares_owned or 0

    px = latest_price(chosen_ticker)
    mv = shares_owned * px if px else None

    keep = []
    for t in txs[:10]:
        keep.append(dict(
            date=t["date"] or t["filed"],
            code=t["code"] or "?",
            label=CODE_LABEL.get(t["code"], t["code"] or "기타"),
            shares=t["shares"] or 0,
            price=t["price"],
            value=(t["shares"] * t["price"]) if (t["shares"] and t["price"]) else None,
            disposed=bool(t["disposed"]),
            sharesAfter=t.get("after"),
            derivative=bool(t["derivative"]),
            security=t.get("security") or "",
            url=t.get("url"),
        ))

    issuer = same[0]["issuer"] if same else g["ticker"]
    relationship = same[0]["relationship"] if same else g["role"]
    latest_filed = same[0]["filed"]

    def fmt(v):
        if v is None:
            return "—"
        if v >= 1e9:
            return f"${v/1e9:,.1f}B"
        if v >= 1e6:
            return f"${v/1e6:,.0f}M"
        return f"${v:,.0f}"

    return dict(
        id=g["id"], kind="form4", nameKo=g["ko"], nameEn=g["en"],
        fund=f"{issuer} · {relationship}", fundShort=f"{chosen_ticker} · {relationship}",
        cagr=None, cagrPeriod=None, cagrBasis=None, note=g["note"], cik=g["cik"],
        reportDate=latest_filed, filingDate=latest_filed, formType="4",
        accession=None, totalValue=mv, totalValueLabel=fmt(mv), positionCount=1,
        holdings=[dict(cusip=f"F4-{chosen_ticker}", issuer=issuer, titleOfClass="보통주", option=None,
                       value=mv or 0, shares=shares_owned, weight=1, change="unchanged",
                       prevShares=shares_owned, sharesDelta=0, ticker=chosen_ticker)],
        form4=dict(issuer=issuer, ticker=chosen_ticker, relationship=relationship,
                   sharesOwned=shares_owned, ownershipPct=None, marketValue=mv,
                   marketValueLabel=fmt(mv), latestDate=latest_filed,
                   ownershipAsOf=as_of or latest_filed, transactions=keep),
        return13f=None, rank=0, no13f=False, dataNote=None,
    )


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int, default=14)
    ap.add_argument("--only", default="", help="쉼표로 구분한 내부자 id 만 수집(점검용: musk,cook)")
    ap.add_argument("--out", default=OUT)
    args = ap.parse_args()
    only = {x.strip() for x in args.only.split(",") if x.strip()}

    out = []
    for g in INSIDERS:
        if only and g["id"] not in only:
            continue
        print(f"  · {g['ko']} ({g['ticker']})", flush=True)
        row = build(g, args.limit)
        if row:
            print(f"      → {row['form4']['ticker']} {row['form4']['latestDate']} "
                  f"{row['form4']['sharesOwned']:,}주 · {row['totalValueLabel']}", flush=True)
            out.append(row)
        time.sleep(0.2)

    payload = dict(
        generatedAt=datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds"),
        source="SEC EDGAR Form 4 (data.sec.gov)",
        gurus=out,
        warnings=WARN,
    )
    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    json.dump(payload, open(args.out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"저장: {args.out} · {len(out)}명 / 경고 {len(WARN)}건", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())

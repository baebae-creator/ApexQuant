#!/usr/bin/env python3
"""ApexQuant — (구버전) SEC EDGAR 구루 데이터 동기화.

⚠️ 2026-12-17 부로 **앱은 이 스크립트의 출력(`src/data/gurus.generated.json`)을 읽지 않는다.**
   앱이 읽는 파일은 `gurus13f.generated.json`(13F·13D) 과 `form4.generated.json`(Form 4) 이고,
   그것을 만드는 것은 `scripts/sec/fetch_sec_13f.py` · `scripts/sec/guru_form4_sync.py` 다.
   `.github/workflows/guru-sync.yml` 도 그 두 스크립트를 돌린다. 이 파일은 19명 목록·
   13D·Form 4를 한 번에 보던 옛 흐름의 기록으로 남겨 둔다(새 작업에 쓰지 않는다).

SEC EDGAR 무료 API(data.sec.gov / www.sec.gov/Archives)만 쓴다. 가짜 종목은 만들지 않는다.

무엇을 만드나 (`src/data/gurus.generated.json`)
  · gurus.<id>.holdings  — 최신 13F-HR information table 상위 보유 종목과 실제 비중(%)
  · gurus.<id>.reportDate / filedAt / totalValueUsd / positionCount / coveragePct
  · gurus.<id>.event13D  — 행동주의 구루의 최근 SC 13D(수정 포함) 공시: CUSIP→티커·발행사
  · insiders             — 주요 기업가 개인 Form 4 중 '장내 매수(P)' 최근 기록과 종목
  · warnings             — 실패한 요청·매핑 실패 CUSIP 등. 조용히 넘어가지 않는다.

사용법
  python3 scripts/sec/guru_sync.py                 # 네트워크 → JSON 생성
  python3 scripts/sec/guru_sync.py --offline       # 캐시만 사용(네트워크 없이 검증)
  python3 scripts/sec/guru_sync.py --out <path>    # 출력 경로 지정
  python3 scripts/sec/guru_sync.py --only buffett,wood

SEC 요구사항: User-Agent 에 연락처를 넣고 초당 10회 이하(아래 RATE_LIMIT). 캐시는 scripts/sec/.cache.
"""
from __future__ import annotations

import argparse
import gzip
import html
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CACHE = os.path.join(ROOT, "scripts", "sec", ".cache")
DEFAULT_OUT = os.path.join(ROOT, "src", "data", "gurus.generated.json")
CUSIP_FALLBACK = os.path.join(ROOT, "scripts", "sec", "cusip_fallback.json")

UA = (os.environ.get("SEC_USER_AGENT") or "ApexQuant research (contact: qkdehdeld@gmail.com)").strip()
RATE_LIMIT = 0.14
_last = 0.0
WARNINGS: list[str] = []

# ---------------------------------------------------------------------------
# 구루 목록 — cik 는 data.sec.gov/submissions 응답의 name 으로 검증한다(테스트가 확인).
#   top: 클론에 담을 상위 종목 수(비중 합 = 그 구루의 상위 N종목 재정규화 100%)
# ---------------------------------------------------------------------------
GURUS = [
    dict(id="buffett", en="Warren Buffett", ko="워런 버핏", fund="Berkshire Hathaway",
         cik="0001067983", category="VALUE", top=10),
    dict(id="klarman", en="Seth Klarman", ko="세스 클라만", fund="Baupost Group",
         cik="0001061768", category="VALUE", top=10),
    dict(id="marks", en="Howard Marks", ko="하워드 막스", fund="Oaktree Capital",
         cik="0000949509", category="VALUE", top=10),
    dict(id="lilu", en="Li Lu", ko="리루", fund="Himalaya Capital",
         cik="0001709323", category="VALUE", top=8),
    dict(id="druckenmiller", en="Stanley Druckenmiller", ko="스탠리 드러켄밀러", fund="Duquesne Family Office",
         cik="0001536411", category="MACRO", top=8),
    dict(id="soros", en="George Soros", ko="조지 소로스", fund="Soros Fund Management",
         cik="0001029160", category="MACRO", top=8),
    dict(id="tudor", en="Paul Tudor Jones", ko="폴 튜더 존스", fund="Tudor Investment",
         cik="0000923093", category="MACRO", top=8),
    dict(id="dalio", en="Ray Dalio", ko="레이 달리오", fund="Bridgewater Associates",
         cik="0001350694", category="MACRO", top=8),
    dict(id="simons", en="Jim Simons", ko="짐 사이먼스", fund="Renaissance Technologies",
         cik="0001037389", category="QUANT", top=10),
    dict(id="asness", en="Cliff Asness", ko="클리프 애스니스", fund="AQR Capital",
         cik="0001167557", category="QUANT", top=10),
    dict(id="griffin", en="Ken Griffin", ko="켄 그리핀", fund="Citadel Advisors",
         cik="0001423053", category="QUANT", top=10),
    dict(id="ackman", en="Bill Ackman", ko="빌 애크먼", fund="Pershing Square",
         cik="0001336528", category="ACTIVIST", top=8, event13d=True),
    dict(id="icahn", en="Carl Icahn", ko="칼 아이칸", fund="Icahn Capital",
         cik="0000921669", category="ACTIVIST", top=8, event13d=True),
    dict(id="loeb", en="Dan Loeb", ko="댄 로브", fund="Third Point",
         cik="0001040273", category="ACTIVIST", top=8, event13d=True),
    dict(id="wood", en="Cathie Wood", ko="캐시 우드", fund="ARK Investment",
         cik="0001697748", category="GROWTH", top=10),
    dict(id="burry", en="Michael Burry", ko="마이클 버리", fund="Scion Asset Management",
         cik="0001649339", category="GROWTH", top=8),
    dict(id="tepper", en="David Tepper", ko="데이비드 테퍼", fund="Appaloosa",
         cik="0001656456", category="GROWTH", top=8),
    dict(id="hohn", en="Christopher Hohn", ko="크리스 혼", fund="TCI Fund Management",
         cik="0001647251", category="GROWTH", top=8),
    dict(id="coleman", en="Chase Coleman", ko="체이스 콜먼", fund="Tiger Global",
         cik="0001167483", category="GROWTH", top=8),
]

# 주요 기업가 개인 Form 4 — 펀드 13F 가 없는 사람들. 매수(P)만 골라 종목을 만든다.
INSIDERS = [
    dict(id="musk", en="Elon Musk", ko="일론 머스크", cik="0001494730", role="Tesla·SpaceX CEO"),
    dict(id="zuckerberg", en="Mark Zuckerberg", ko="마크 저커버그", cik="0001548760", role="Meta CEO"),
    dict(id="bezos", en="Jeff Bezos", ko="제프 베이조스", cik="0001043298", role="Amazon 창업자"),
    dict(id="cook", en="Tim Cook", ko="팀 쿡", cik="0001214156", role="Apple CEO"),
    dict(id="nadella", en="Satya Nadella", ko="사티아 나델라", cik="0001513142", role="Microsoft CEO"),
    dict(id="ellison", en="Larry Ellison", ko="래리 엘리슨", cik="0000901999", role="Oracle 창업자"),
    dict(id="saylor", en="Michael Saylor", ko="마이클 세일러", cik="0001079782", role="Strategy 의장"),
    dict(id="jensen", en="Jensen Huang", ko="젠슨 황", cik="0001197649", role="NVIDIA CEO"),
]

# Form 4 매수를 이 기간 안에서만 인정한다(너무 오래된 매수를 지금 신호로 쓰지 않는다).
INSIDER_WINDOW_DAYS = 730


# ---------------------------------------------------------------------------
# HTTP (캐시 + 레이트리밋)
# ---------------------------------------------------------------------------
def _cache_key(url: str) -> str:
    return re.sub(r"[^A-Za-z0-9._-]+", "_", url)[-180:]


def fetch(url: str, *, offline: bool = False, binary: bool = False, retries: int = 3):
    global _last
    os.makedirs(CACHE, exist_ok=True)
    path = os.path.join(CACHE, _cache_key(url))
    if os.path.exists(path) and os.path.getsize(path) > 0:
        with open(path, "rb") as f:
            data = f.read()
        return data if binary else data.decode("utf-8", "replace")
    if offline:
        raise RuntimeError(f"offline: 캐시 없음 {url}")
    wait = RATE_LIMIT - (time.time() - _last)
    if wait > 0:
        time.sleep(wait)
    last_err: Exception | None = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(
                url,
                headers={"User-Agent": UA, "Accept-Encoding": "gzip, deflate", "Accept": "*/*"},
            )
            with urllib.request.urlopen(req, timeout=45) as r:
                data = r.read()
            if data[:2] == b"\x1f\x8b":
                data = gzip.decompress(data)
            _last = time.time()
            with open(path, "wb") as f:
                f.write(data)
            return data if binary else data.decode("utf-8", "replace")
        except Exception as e:  # noqa: BLE001
            last_err = e
            time.sleep(1.2 * (attempt + 1))
    raise RuntimeError(f"SEC 요청 실패 {url} ({last_err})")


def sec_json(url: str, *, offline: bool = False):
    return json.loads(fetch(url, offline=offline))


def _strip_tag(tag: str) -> str:
    return tag.split("}")[-1]


# ---------------------------------------------------------------------------
# CUSIP → 티커 (OpenFIGI 무료 API + 커밋된 폴백 + 로컬 캐시)
# ---------------------------------------------------------------------------
_CUSIP_MAP: dict[str, str] = {}

# 앱이 시세를 받을 수 있는 미국 티커 모양만 통과시킨다(WBD*, 'ZS 0 07/15/28' 같은 값을 막는다).
_TICKER_RE = re.compile(r"^[A-Z][A-Z0-9.\-]{0,6}$")


def _clean_ticker(t: str) -> str:
    t = (t or "").strip().upper().replace("/", "-").replace(" ", "")
    if t.endswith("*"):
        t = t[:-1]
    return t if _TICKER_RE.match(t) else ""


def row_ticker(row: dict) -> str:
    """OpenFIGI 행의 티커 — 클래스 표기(BRK/B)는 Yahoo 표기(BRK-B)로, 뒤 '*' 는 떼어 낸다."""
    return _clean_ticker(str(row.get("ticker") or ""))



def _load_cusip_map() -> None:
    if os.path.exists(CUSIP_FALLBACK):
        try:
            with open(CUSIP_FALLBACK) as f:
                _CUSIP_MAP.update(json.load(f))
        except Exception:  # noqa: BLE001
            pass
    cache_path = os.path.join(CACHE, "cusip_ticker.json")
    if os.path.exists(cache_path):
        try:
            with open(cache_path) as f:
                cached = json.load(f)
            # 예전 실행에서 들어간 잘못된 값(WBD*, 채권 티커)은 버리고 다시 매핑한다.
            _CUSIP_MAP.update({k: v for k, v in cached.items() if not v or _clean_ticker(v)})
        except Exception:  # noqa: BLE001
            pass


def _save_cusip_cache() -> None:
    os.makedirs(CACHE, exist_ok=True)
    with open(os.path.join(CACHE, "cusip_ticker.json"), "w") as f:
        json.dump(_CUSIP_MAP, f, ensure_ascii=False, indent=0, sort_keys=True)


_YAHOO_UA = {"User-Agent": "Mozilla/5.0 (ApexQuant research)"}
_NAME_MAP_PATH = os.path.join(CACHE, "name_ticker.json")


def resolve_by_name(issuer: str) -> str:
    """발행사 이름으로 미국 상장 티커를 찾는다(Yahoo 검색). 실패하면 빈 문자열."""
    name = re.sub(r"\s*-\s*US$", "", issuer or "").strip()
    if not name:
        return ""
    cache: dict[str, str] = {}
    if os.path.exists(_NAME_MAP_PATH):
        try:
            with open(_NAME_MAP_PATH) as f:
                cache = json.load(f)
        except Exception:  # noqa: BLE001
            cache = {}
    if name in cache:
        return cache[name]
    url = "https://query1.finance.yahoo.com/v1/finance/search?" + urllib.parse.urlencode(
        {"q": name, "quotesCount": 8, "newsCount": 0, "enableFuzzyQuery": "false"}
    )
    pick = ""
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=_YAHOO_UA), timeout=30) as r:
            d = json.loads(r.read().decode("utf-8", "replace"))
        for q in d.get("quotes") or []:
            sym = _clean_ticker(str(q.get("symbol") or ""))
            if not sym or q.get("quoteType") != "EQUITY":
                continue
            if (q.get("exchange") or "") in ("NYQ", "NMS", "NGM", "NCM", "ASE", "PCX", "BATS"):
                pick = sym
                break
    except Exception as e:  # noqa: BLE001
        WARNINGS.append(f"이름→티커 검색 실패({name}): {e}")
    cache[name] = pick
    os.makedirs(CACHE, exist_ok=True)
    with open(_NAME_MAP_PATH, "w") as f:
        json.dump(cache, f, ensure_ascii=False, indent=0, sort_keys=True)
    return pick


def map_cusips(cusips: list[str], *, offline: bool = False) -> dict[str, str]:
    """CUSIP 목록을 미국 상장 주식 티커로 바꾼다. 실패는 빈 문자열로 캐시하고 warnings 에 남긴다."""
    missing = [c for c in dict.fromkeys(cusips) if c and c not in _CUSIP_MAP]
    if missing and offline:
        for c in missing:
            _CUSIP_MAP[c] = ""
        return {c: _CUSIP_MAP.get(c, "") for c in cusips}

    for i in range(0, len(missing), 10):
        chunk = missing[i : i + 10]
        body = json.dumps([{"idType": "ID_CUSIP", "idValue": c} for c in chunk]).encode()
        req = urllib.request.Request(
            "https://api.openfigi.com/v3/mapping",
            data=body,
            headers={"Content-Type": "application/json", "User-Agent": UA},
        )
        res = None
        for attempt in range(5):
            try:
                with urllib.request.urlopen(req, timeout=45) as r:
                    res = json.loads(r.read().decode("utf-8", "replace"))
                break
            except urllib.error.HTTPError as e:  # 429 = 분당 한도. 기다렸다 다시 보낸다.
                if e.code == 429:
                    time.sleep(12 + attempt * 6)
                    continue
                WARNINGS.append(f"OpenFIGI 요청 실패({len(chunk)}건): {e}")
                break
            except Exception as e:  # noqa: BLE001
                WARNINGS.append(f"OpenFIGI 요청 실패({len(chunk)}건): {e}")
                break
        if res is None:
            continue
        for cusip, entry in zip(chunk, res):
            rows = (entry or {}).get("data") or []
            # 주식(Equity)만 쓴다 — 채권·전환사채는 13F 에도 섞여 있어 클론 종목이 될 수 없다.
            eq = [r for r in rows if (r.get("marketSector") or "Equity") == "Equity" and r.get("ticker")]
            pick = ""
            # OpenFIGI exchCode: 'US' 가 미국 종합, U* 는 미국 거래소(NYSE·Nasdaq 등),
            # MM/MF/MU 는 코드에 '*' 가 붙는 미국 라인이다. 해외 코드(GR·ER·PO…)는 쓰지 않는다.
            for group in (("US",), ("UA",), ("U*",), ("MM", "MF", "MU")):
                for row in eq:
                    code = str(row.get("exchCode") or "")
                    if not (code in group or ("U*" in group and code.startswith("U"))):
                        continue
                    t = row_ticker(row)
                    if t:
                        pick = t
                        break
                if pick:
                    break
            if not pick:
                # 미국 거래소 코드가 없으면 해외 상장 티커(K7X 같은 것)를 쓰지 않는다.
                # 일단 이름으로 미국 티커를 찾아보고(resolve_by_name), 없으면 비워 둔다.
                name = (rows[0].get("name") if rows else "") or ""
                pick = resolve_by_name(name) if name else ""
            _CUSIP_MAP[cusip] = pick
            if not pick:
                WARNINGS.append(f"CUSIP→티커 매핑 실패: {cusip} ({(rows[0].get('name') if rows else 'unknown')})")
        time.sleep(2.5)  # OpenFIGI: 분당 25회 한도
    _save_cusip_cache()
    return {c: _CUSIP_MAP.get(c, "") for c in cusips}


# ---------------------------------------------------------------------------
# 13F-HR
# ---------------------------------------------------------------------------
def list_filings(cik: str, *, offline: bool = False) -> tuple[str, list[dict]]:
    d = sec_json(f"https://data.sec.gov/submissions/CIK{cik}.json", offline=offline)
    recent = d["filings"]["recent"]
    rows = []
    for i, form in enumerate(recent["form"]):
        rows.append(
            dict(
                form=form,
                filedAt=recent["filingDate"][i],
                reportDate=recent["reportDate"][i],
                accession=recent["accessionNumber"][i],
                primaryDoc=recent["primaryDocument"][i],
            )
        )
    return d.get("name") or "", rows


def holdings_for(cik: str, filing: dict, *, offline: bool = False) -> list[dict]:
    """13F information table XML 파싱 — infoTable/... 노드 값을 dict 로."""
    acc = filing["accession"].replace("-", "")
    base = f"https://www.sec.gov/Archives/edgar/data/{int(cik)}/{acc}"
    try:
        idx = sec_json(f"{base}/index.json", offline=offline)
    except RuntimeError as e:
        WARNINGS.append(str(e))
        return []
    names = [it["name"] for it in idx["directory"]["item"]]
    xmls = [n for n in names if n.lower().endswith(".xml") and n.lower() != "primary_doc.xml"]
    for name in xmls:
        try:
            raw = fetch(f"{base}/{name}", offline=offline)
        except RuntimeError as e:
            WARNINGS.append(str(e))
            continue
        if "informationTable" not in raw:
            continue
        try:
            root = ET.fromstring(raw)
        except ET.ParseError:
            continue
        rows: list[dict] = []
        for node in root.iter():
            if _strip_tag(node.tag) != "infoTable":
                continue
            rec: dict[str, str] = {}
            for child in node.iter():
                t = _strip_tag(child.tag)
                if t in ("nameOfIssuer", "titleOfClass", "cusip", "value", "sshPrnamt", "sshPrnamtType", "putCall"):
                    rec[t] = (child.text or "").strip()
            if not rec.get("cusip"):
                continue
            def num(v: str | None) -> float:
                try:
                    return float(v or 0)
                except ValueError:
                    return 0.0
            value = num(rec.get("value"))
            shares = num(rec.get("sshPrnamt"))
            if value <= 0 and shares <= 0:
                continue
            rows.append(dict(cusip=rec["cusip"], issuer=rec.get("nameOfIssuer", ""),
                             title=rec.get("titleOfClass", ""), option=(rec.get("putCall") or "").strip(),
                             value=value, shares=shares))
        if rows:
            return rows
    return []


def _aggregate(rows: list[dict]) -> dict[tuple[str, str], dict]:
    agg: dict[tuple[str, str], dict] = {}
    for r in rows:
        key = (r["cusip"], r["option"])
        cur = agg.get(key)
        if cur is None:
            agg[key] = dict(cusip=r["cusip"], issuer=r["issuer"], option=r["option"],
                            value=r["value"], shares=r["shares"])
        else:
            cur["value"] += r["value"]
            cur["shares"] += r["shares"]
    return agg


def guru_13f(g: dict, *, offline: bool = False) -> dict:
    out: dict = dict(
        cik=g["cik"], category=g["category"],
        form=None, reportDate=None, filedAt=None, accession=None,
        totalValueUsd=0, positionCount=0, coveragePct=0,
        holdings=[], event13D=None, warnings=[],
    )
    try:
        sec_name, filings = list_filings(g["cik"], offline=offline)
        out["secName"] = sec_name
    except RuntimeError as e:
        out["warnings"].append(str(e))
        return out

    used = None
    for filing in filings:
        if not filing["form"].startswith("13F-HR"):
            continue
        rows = holdings_for(g["cik"], filing, offline=offline)
        total = sum(r["value"] for r in rows)
        if rows and total > 0:
            used = (filing, rows, total)
            break

    if used is None:
        out["warnings"].append("13F-HR information table 을 찾지 못했습니다(13F-NT 만 제출한 펀드일 수 있습니다).")
        return out

    filing, rows, total = used
    # 2023-01 이전 공시는 천 달러 단위다.
    if filing["filedAt"] < "2023-01-01" and total < 5e8 and len(rows) > 3:
        for r in rows:
            r["value"] *= 1000
        total = sum(r["value"] for r in rows)

    agg = _aggregate(rows)
    stock = {k: v for k, v in agg.items() if not v["option"]}
    if not stock:
        stock = agg
    stock_total = sum(v["value"] for v in stock.values()) or total
    ranked = sorted(stock.values(), key=lambda v: v["value"], reverse=True)
    top = ranked[: g.get("top", 10)]
    mapped = map_cusips([r["cusip"] for r in top], offline=offline)

    holdings = []
    for r in top:
        ticker = _clean_ticker(mapped.get(r["cusip"], ""))
        if not ticker:
            continue
        holdings.append(dict(
            ticker=ticker,
            cusip=r["cusip"],
            issuer=r["issuer"],
            weightPct=round(r["value"] / stock_total * 100, 2),
            valueUsd=round(r["value"]),
        ))
    covered = sum(h["weightPct"] for h in holdings)
    out.update(
        form=filing["form"],
        reportDate=filing["reportDate"],
        filedAt=filing["filedAt"],
        accession=filing["accession"],
        totalValueUsd=round(stock_total),
        positionCount=len(stock),
        coveragePct=round(covered, 2),
        holdings=holdings,
    )
    if len(holdings) < len(top):
        out["warnings"].append(f"{len(top) - len(holdings)}개 종목은 CUSIP→티커 매핑 실패로 제외했습니다.")
    if not holdings:
        out["warnings"].append("상위 종목 중 티커를 확인한 것이 없습니다.")

    if g.get("event13d"):
        out["event13D"] = latest_13d(g["cik"], filings, offline=offline)
    return out


# ---------------------------------------------------------------------------
# SC 13D — 행동주의 이벤트(발행사·CUSIP)
# ---------------------------------------------------------------------------
def _plain(raw: str) -> str:
    t = re.sub(r"(?is)<(script|style).*?</\1>", " ", raw)
    t = re.sub(r"(?s)<[^>]+>", " ", t)
    return re.sub(r"\s+", " ", html.unescape(t))


def latest_13d(cik: str, filings: list[dict], *, offline: bool = False) -> dict | None:
    cand = [f for f in filings if f["form"].split("/")[0].strip().upper() == "SC 13D"]
    for f in cand[:3]:
        acc = f["accession"].replace("-", "")
        url = f"https://www.sec.gov/Archives/edgar/data/{int(cik)}/{acc}/{f['primaryDoc']}"
        try:
            text = _plain(fetch(url, offline=offline))
        except RuntimeError as e:
            WARNINGS.append(str(e))
            continue
        cusip = None
        m = re.search(r"(?i)\(title of class of securities\)\s*([0-9A-Z]{8}[0-9]?)", text)
        if m:
            cusip = m.group(1)
        else:
            m = re.search(r"(?i)cusip\s*(?:number|no\.?)?\s*([0-9A-Z]{8}[0-9]?)", text)
            cusip = m.group(1) if m else None
        issuer = None
        m = re.search(r"([A-Z0-9][A-Za-z0-9 .,&'\-]{2,70}?)\s*\(Name of Issuer\)", text)
        if m:
            issuer = m.group(1).strip()
        ticker = ""
        if cusip:
            ticker = map_cusips([cusip], offline=offline).get(cusip, "")
        return dict(form=f["form"], filedAt=f["filedAt"], cusip=cusip,
                    issuer=issuer, ticker=ticker or None, accession=f["accession"])
    return None


# ---------------------------------------------------------------------------
# Form 4 — 주요 기업가 개인 장내 매수
# ---------------------------------------------------------------------------
def insider_form4(person: dict, *, offline: bool = False) -> dict:
    out: dict = dict(clone_of=None, id=person["id"], en=person["en"], ko=person["ko"],
                     cik=person["cik"], role=person["role"],
                     lastPurchase=None, lastSale=None, purchases=[], warnings=[])
    try:
        _, filings = list_filings(person["cik"], offline=offline)
    except RuntimeError as e:
        out["warnings"].append(str(e))
        return out
    cutoff = (datetime.now(timezone.utc) - timedelta(days=INSIDER_WINDOW_DAYS)).date().isoformat()
    f4 = [f for f in filings if f["form"] == "4"][:40]
    for f in f4:
        if f["filedAt"] < cutoff and out["lastPurchase"] and out["lastSale"]:
            break
        acc = f["accession"].replace("-", "")
        base = f"https://www.sec.gov/Archives/edgar/data/{int(person['cik'])}/{acc}"
        try:
            idx = sec_json(f"{base}/index.json", offline=offline)
        except RuntimeError:
            continue
        xmls = [i["name"] for i in idx["directory"]["item"]
                if i["name"].lower().endswith(".xml") and "xsl" not in i["name"].lower()]
        for name in xmls:
            try:
                raw = fetch(f"{base}/{name}", offline=offline)
            except RuntimeError:
                continue
            if "ownershipDocument" not in raw:
                continue
            try:
                root = ET.fromstring(raw)
            except ET.ParseError:
                continue
            sym = ""
            for node in root.iter():
                if _strip_tag(node.tag) == "issuerTradingSymbol":
                    sym = (node.text or "").strip().upper()
                    break
            for txn in root.iter():
                if _strip_tag(txn.tag) != "nonDerivativeTransaction":
                    continue
                code = ""
                date = ""
                shares = 0.0
                price = 0.0
                for child in txn.iter():
                    t = _strip_tag(child.tag)
                    if t == "transactionCode":
                        code = (child.text or "").strip().upper()
                    elif t == "transactionDate":
                        v = next((c for c in child.iter() if _strip_tag(c.tag) == "value"), None)
                        date = ((v.text if v is not None else child.text) or "").strip()
                    elif t == "transactionShares":
                        v = next((c for c in child.iter() if _strip_tag(c.tag) == "value"), None)
                        shares = float((v.text if v is not None else "0") or 0)
                    elif t == "transactionPricePerShare":
                        v = next((c for c in child.iter() if _strip_tag(c.tag) == "value"), None)
                        price = float((v.text if v is not None else "0") or 0)
                rec = dict(ticker=sym or None, date=date or f["filedAt"], code=code,
                           shares=shares, price=price,
                           valueUsd=round(shares * price) if price > 0 else None,
                           form=f["form"], accession=f["accession"])
                if code == "P" and rec["ticker"]:
                    out["purchases"].append(rec)
                    if out["lastPurchase"] is None:
                        out["lastPurchase"] = rec
                elif code == "S" and rec["ticker"] and out["lastSale"] is None:
                    out["lastSale"] = rec
            break
        if out["lastPurchase"] and out["lastSale"]:
            break
    # 400일 밖의 매수는 '지금 신호'로 쓰지 않는다.
    out["purchases"] = [p for p in out["purchases"] if p["date"] >= cutoff][:12]
    if out["lastPurchase"] and out["lastPurchase"]["date"] < cutoff:
        out["lastPurchase"] = None
    if out["lastSale"] and out["lastSale"]["date"] < cutoff:
        out["lastSale"] = None
    return out


# ---------------------------------------------------------------------------
# main
# ---------------------------------------------------------------------------
def build(only: set[str] | None, *, offline: bool = False) -> dict:
    _load_cusip_map()
    gurus: dict[str, dict] = {}
    for g in GURUS:
        if only and g["id"] not in only:
            continue
        before = len(WARNINGS)
        data = guru_13f(g, offline=offline)
        data.update(id=g["id"], en=g["en"], ko=g["ko"], fund=g["fund"])
        gurus[g["id"]] = data
        flag = "OK " if data.get("holdings") else "!! "
        print(f"{flag}{g['id']:14s} {len(data.get('holdings') or []):2d} holdings · "
              f"{data.get('reportDate') or '-'} · {len(WARNINGS) - before} warning(s)")

    people = []
    if not only or "insider" in only:
        for p in INSIDERS:
            data = insider_form4(p, offline=offline)
            people.append(data)
            lp = data.get("lastPurchase")
            print(f"{'OK ' if lp else '.. '}insider {p['id']:12s} "
                  f"{(lp or {}).get('ticker') or '-'} {(lp or {}).get('date') or ''}")

    trades: dict[str, dict] = {}
    for p in people:
        for t in p.get("purchases") or []:
            cur = trades.setdefault(t["ticker"], dict(ticker=t["ticker"], people=[], valueUsd=0, lastDate=t["date"]))
            if p["id"] not in cur["people"]:
                cur["people"].append(p["id"])
            cur["valueUsd"] += t.get("valueUsd") or 0
            cur["lastDate"] = max(cur["lastDate"], t["date"])

    return dict(
        generatedAt=datetime.now(timezone.utc).replace(microsecond=0).isoformat(),
        source="SEC EDGAR — 13F-HR information tables, SC 13D, Form 4 (owner transactions)",
        warnings=WARNINGS,
        gurus=gurus,
        insiders=dict(
            windowDays=INSIDER_WINDOW_DAYS,
            people=people,
            book=sorted(trades.values(), key=lambda x: (-len(x["people"]), -x["valueUsd"])),
        ),
    )


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--offline", action="store_true", help="캐시만 사용")
    ap.add_argument("--out", default=DEFAULT_OUT)
    ap.add_argument("--only", default="", help="쉼표로 구분한 구루 id (예: buffett,wood)")
    args = ap.parse_args()
    only = {s.strip() for s in args.only.split(",") if s.strip()} or None
    data = build(only, offline=args.offline)
    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    with open(args.out, "w") as f:
        json.dump(data, f, ensure_ascii=False, indent=1, sort_keys=False)
        f.write("\n")
    n = sum(1 for g in data["gurus"].values() if g.get("holdings"))
    print(f"\nwrote {args.out} · gurus with holdings {n}/{len(data['gurus'])} · "
          f"insider buys {len(data['insiders']['book'])} · warnings {len(data['warnings'])}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

#!/usr/bin/env python3
"""
ApexQuant — SEC EDGAR 13F-HR / 13D·13G 수집·파싱 스크립트 (2026-12-17 이식)

실제 SEC EDGAR 공시(data.sec.gov, www.sec.gov/Archives)만으로 **앱이 실제로 읽는**
`src/data/gurus13f.generated.json` 을 만든다. 가짜 보유 종목은 만들지 않는다.

  · 원본은 구루픽(gurufollow)의 `scripts/fetch_sec_13f.py` — 같은 83명 구루 목록이다.
  · ApexQuant 는 `stocks`·`bulk`(종목 검색·FRESH 목록 복제본)를 쓰지 않아 파일에서 뺀다.
    (앱 번들 크기를 줄이려는 것 — 데이터 자체는 같다.)
  · 07:00 KST `.github/workflows/guru-sync.yml` 이 이 스크립트를 돌린다.

  · 13F-HR: 100명 이상 구루(헤지펀드·행동주의·국부펀드 등)의 최신 분기 보유 종목과
    최근 6분기 히스토리(분기별 비중 추이 → `holdings[].trend`)를 수집한다.
  · 예상 평균 매입단가(estAvg): 최근 6분기 13F 보고 가액/주식수(분기말 시세)와
    분기별 순증 주식수로 가중평균을 계산한다(추정치). 현재가(Yahoo) 대비 괴리율(premiumPct)도 붙인다.
  · 13D/13G: 공시 원문(XML/HTML)에서 대상 회사·CIK·CUSIP·티커·지분율(%)·취득 사유를
    파싱해 `fresh13d`(FRESH 13D 피드)로 저장한다.
  · `overlap`: 여러 구루가 함께 보유/신규 매수한 종목의 컨센서스 순위.
  · `consensus`: 이번 분기 신규·확대 매수 기준 매수 컨센서스.
  · `stocks`: 종목별 보유 구루 목록(검색·종목 상세용).

사용법
  python3 scripts/fetch_sec_13f.py                # 전체 수집
  python3 scripts/fetch_sec_13f.py --no-prices    # 시세/티커 조회 없이 13F만 (오프라인 테스트)
  python3 scripts/fetch_sec_13f.py --out <path>   # 출력 경로 지정

SEC 요구사항: User-Agent 에 연락처를 넣고 초당 10회 이하로 요청한다(RATE_LIMIT).
  · 제출목록(submissions)·index.json 처럼 자주 바뀌는 문서는 CACHE_TTL(기본 6시간)이 지나면 다시 받는다.
  · 공시 원문 XML 은 바뀌지 않으므로 캐시를 계속 쓴다.
"""
from __future__ import annotations

import argparse
import calendar
import gzip
import html
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from bisect import bisect_right
from datetime import date, datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, "scripts", "sec", ".cache")
DEFAULT_OUT = os.path.join(ROOT, "src", "data", "gurus13f.generated.json")

# SEC 는 연락처가 담긴 User-Agent 를 요구한다. Secret(SEC_USER_AGENT)은 비어 있거나, 한글·줄바꿈처럼
# HTTP 헤더에 못 쓰는 문자가 섞여 있을 수 있다 — 그대로 넣으면 urllib 이 "Invalid header value" 로
# 모든 요청을 거부해 83명 전원이 '13F 없음'이 된다(2026-12-17 Actions 실패 원인).
# 그래서 값이 헤더로 쓸 수 없으면 저장소 공용 연락처 UA 로 내려간다.
FALLBACK_UA = "ApexQuant research app (contact: qkdehdeld@gmail.com)"


def safe_user_agent(raw: str | None) -> tuple[str, str]:
    """(헤더로 쓸 UA, 어디서 왔는지) — 쓸 수 없는 값은 버린다."""
    cand = (raw or "").strip()
    if not cand:
        return FALLBACK_UA, "default(empty)"
    try:
        cand.encode("latin-1")
    except UnicodeEncodeError:
        return FALLBACK_UA, "default(non-ASCII secret)"
    if any(ord(c) < 32 or ord(c) == 127 for c in cand):
        return FALLBACK_UA, "default(control chars in secret)"
    # SEC 권장 형식: 앱/회사 이름 + 연락처 이메일
    if "@" not in cand:
        return f"{cand} (contact: qkdehdeld@gmail.com)", "secret(+contact)"
    return cand, "secret"


USER_AGENT, USER_AGENT_SOURCE = safe_user_agent(os.environ.get("SEC_USER_AGENT"))
RATE_LIMIT = 0.15  # seconds between SEC requests (≤ 6.6 req/s)
# 제출목록·index.json 같은 변경 가능 문서의 캐시 유효시간(초). 기본 6시간.
CACHE_TTL = int(os.environ.get("SEC_CACHE_TTL", str(6 * 3600)))
# 13F 보유 비중 추이·예상 평단가에 쓰는 분기 수
HISTORY_QUARTERS = int(os.environ.get("SEC_HISTORY_QUARTERS", "6"))
# 티커 매핑·시세·평단가를 붙이는 구루당 상위 종목 수
TICKER_TOP_N = int(os.environ.get("SEC_TICKER_TOP_N", "20"))
# FRESH 13D 피드
#  · 13D(행동주의)는 드물어 더 넓은 기간(180일)에서 최대 45건,
#  · 13G(패시브)는 최근 45일에서 최대 45건을 고른다.
FRESH13D_DAYS = int(os.environ.get("SEC_FRESH13D_DAYS", "45"))
FRESH13D_13D_DAYS = int(os.environ.get("SEC_FRESH13D_13D_DAYS", "180"))
FRESH13D_LIMIT = int(os.environ.get("SEC_FRESH13D_LIMIT", "90"))
FRESH13D_13D_LIMIT = int(os.environ.get("SEC_FRESH13D_13D_LIMIT", "45"))
FRESH13D_PER_GURU = int(os.environ.get("SEC_FRESH13D_PER_GURU", "2"))
FRESH13D_13D_PER_GURU = int(os.environ.get("SEC_FRESH13D_13D_PER_GURU", "5"))

_last_request = 0.0
WARNINGS: list[str] = []

# ---------------------------------------------------------------------------
# 구루 목록. cik 는 data.sec.gov/submissions/CIK##########.json 의 name 으로 검증한다.
# cagr 이 None 이면 "공개 연평균 수익률 미공개" → 13F 계산 수익률로 정렬한다.
# ---------------------------------------------------------------------------
GURUS = [
    dict(id="simons", ko="짐 사이먼스", en="Jim Simons", fund="Renaissance Technologies",
         short="Renaissance", cik="0001037389", cagr=39.1, period="1988–2018",
         basis="메달리온 펀드 순수익률(보도 기준)",
         note="13F에는 메달리온 펀드가 아닌 르네상스의 다른 펀드 보유 종목이 나옵니다. 메달리온은 13F 공시 대상이 아닙니다."),
    dict(id="robertson", ko="줄리언 로버트슨", en="Julian Robertson", fund="Tiger Management",
         short="Tiger", cik=None, cagr=31.7, period="1980–1998",
         basis="타이거 펀드 순수익률(보도 기준)",
         note="타이거 매니지먼트는 2000년 펀드를 청산해 현재 13F 공시가 없습니다."),
    dict(id="soros", ko="조지 소로스", en="George Soros", fund="Soros Fund Management",
         short="Soros Fund", cik="0001029160", cagr=30.0, period="1969–2000",
         basis="퀀텀 펀드 연평균(보도 기준)", note=None),
    dict(id="druckenmiller", ko="스탠리 드러켄밀러", en="Stanley Druckenmiller", fund="Duquesne Family Office",
         short="Duquesne", cik="0001536411", cagr=30.0, period="1986–2010",
         basis="듀케인 펀드 연평균(보도 기준)", note=None),
    dict(id="cohen", ko="스티븐 코헨", en="Steven Cohen", fund="Point72 Asset Management",
         short="Point72", cik="0001603466", cagr=29.0, period="1992–2013",
         basis="SAC 캐피털 연평균(보도 기준)", note=None),
    dict(id="tudor", ko="폴 튜더 존스", en="Paul Tudor Jones", fund="Tudor Investment Corp",
         short="Tudor", cik="0000923093", cagr=27.2, period="1984–2010",
         basis="튜더 퓨처스 펀드 연평균(보도 기준)", note=None),
    dict(id="tepper", ko="데이비드 테퍼", en="David Tepper", fund="Appaloosa LP",
         short="Appaloosa", cik="0001656456", cagr=25.0, period="1993–2024",
         basis="아팔루사 연평균(보도 기준)", note=None),
    dict(id="loeb", ko="댄 로브", en="Dan Loeb", fund="Third Point LLC",
         short="Third Point", cik="0001040273", cagr=20.0, period="1995–2024",
         basis="서드포인트 총수익률 기준(비용 차감 전)", note=None),
    dict(id="buffett", ko="워런 버핏", en="Warren Buffett", fund="Berkshire Hathaway",
         short="Berkshire", cik="0001067983", cagr=19.9, period="1965–2024",
         basis="버크셔 주당 장부가 연평균(주주서한)", note=None),
    dict(id="griffin", ko="켄 그리핀", en="Ken Griffin", fund="Citadel Advisors",
         short="Citadel", cik="0001423053", cagr=19.0, period="1990–2024",
         basis="시타델 플래그십 순수익률(보도 기준)", note=None),
    dict(id="klarman", ko="세스 클라만", en="Seth Klarman", fund="Baupost Group",
         short="Baupost", cik="0001061768", cagr=17.0, period="1983–2024",
         basis="바우포스트 순수익률(보도 기준)", note=None),
    dict(id="ackman", ko="빌 애크먼", en="Bill Ackman", fund="Pershing Square Capital Management",
         short="Pershing Square", cik="0001336528", cagr=16.9, period="2004–2020",
         basis="퍼싱스퀘어 순수익률(보도 기준)", note=None),
    dict(id="dalio", ko="레이 달리오", en="Ray Dalio", fund="Bridgewater Associates",
         short="Bridgewater", cik="0001350694", cagr=13.0, period="1991–2016",
         basis="퓨어 알파 순수익률(보도 기준)", note="13F에는 퓨어 알파가 아닌 브리지워터의 상장주식 보유분만 나옵니다."),
    dict(id="icahn", ko="칼 아이칸", en="Carl Icahn", fund="Icahn Capital",
         short="Icahn", cik=None, cagr=10.0, period="1994–2024",
         basis="아이칸 엔터프라이즈 주주수익률 기준", note="아이칸 캐피털은 13F-NT(보유내역 타사 제출)만 제출해 앱에서 보유 종목을 표시할 수 없습니다."),
    # 공개 연평균 수익률이 널리 확정되지 않은 구루 — 13F 계산 수익률로 정렬
    dict(id="lilu", ko="리루", en="Li Lu", fund="Himalaya Capital Management",
         short="Himalaya", cik="0001709323", cagr=None, period=None, basis=None, note=None),
    dict(id="hohn", ko="크리스 혼", en="Christopher Hohn", fund="TCI Fund Management",
         short="TCI", cik="0001647251", cagr=None, period=None, basis=None, note=None),
    dict(id="coleman", ko="체이스 콜먼", en="Chase Coleman", fund="Tiger Global Management",
         short="Tiger Global", cik="0001167483", cagr=None, period=None, basis=None, note=None),
    dict(id="mandel", ko="스티브 맨델", en="Steve Mandel", fund="Lone Pine Capital",
         short="Lone Pine", cik="0001061165", cagr=None, period=None, basis=None, note=None),
    dict(id="halvorsen", ko="올레 할보르센", en="Ole Andreas Halvorsen", fund="Viking Global Investors",
         short="Viking", cik="0001103804", cagr=None, period=None, basis=None, note=None),
    dict(id="laffont", ko="필립 라퐁", en="Philippe Laffont", fund="Coatue Management",
         short="Coatue", cik="0001135730", cagr=None, period=None, basis=None, note=None),
    dict(id="englander", ko="이지 잉글랜더", en="Izzy Englander", fund="Millennium Management",
         short="Millennium", cik="0001273087", cagr=None, period=None, basis=None, note=None),
    # ── 2026-12-11 추가: 거대 기업가·국부펀드·기업 투자 13F ──────────────────
    dict(id="gates", ko="빌 게이츠", en="Bill Gates", fund="Bill & Melinda Gates Foundation Trust",
         short="Gates Foundation", cik="0001166559", cagr=None, period=None, basis=None,
         note="빌 게이츠 개인 계좌가 아니라 게이츠 재단 트러스트의 13F입니다. 재단 기금의 미국 상장주식 보유분만 나옵니다."),
    dict(id="son", ko="손정의", en="Masayoshi Son", fund="SoftBank Group",
         short="SoftBank", cik="0001065521", cagr=None, period=None, basis=None,
         note="손정의 개인이 아니라 소프트뱅크 그룹 법인의 13F입니다. 비전펀드의 비상장·해외 투자는 대부분 빠집니다."),
    dict(id="thiel", ko="피터 틸", en="Peter Thiel", fund="Thiel Macro",
         short="Thiel Macro", cik="0001562087", cagr=None, period=None, basis=None, note=None),
    dict(id="baron", ko="론 바론", en="Ron Baron", fund="Baron Capital (BAMCO)",
         short="Baron", cik="0001017918", cagr=None, period=None, basis=None,
         note="론 바론이 이끄는 바론 캐피털의 13F입니다. 테슬라를 장기 보유한 것으로 유명합니다."),
    dict(id="nvidia", ko="젠슨 황", en="Jensen Huang", fund="NVIDIA Corp (자사 13F)",
         short="NVIDIA", cik="0001045810", cagr=None, period=None, basis=None,
         note="젠슨 황이 이끄는 NVIDIA 법인의 투자 포트폴리오 13F입니다. 개인 계좌가 아닙니다."),
    dict(id="alphabet", ko="순다르 피차이", en="Sundar Pichai", fund="Alphabet (자사 13F)",
         short="Alphabet", cik="0001652044", cagr=None, period=None, basis=None,
         note="알파벳 법인의 투자 포트폴리오 13F입니다. 구글 모회사의 상장주식 보유분만 나옵니다."),
    dict(id="nps", ko="국민연금", en="National Pension Service", fund="National Pension Service",
         short="NPS", cik="0001608046", cagr=None, period=None, basis=None,
         note="국민연금공단이 미국 SEC에 제출하는 13F입니다. 국내 주식·채권 보유는 포함되지 않습니다."),
    dict(id="pif", ko="사우디 국부펀드", en="Public Investment Fund", fund="Public Investment Fund (PIF)",
         short="PIF", cik="0001767640", cagr=None, period=None, basis=None,
         note="사우디 국부펀드(PIF)의 미국 상장주식 13F입니다."),
    dict(id="nbim", ko="노르웨이 국부펀드", en="Norges Bank Investment Mgmt", fund="Norges Bank (NBIM)",
         short="NBIM", cik="0001374170", cagr=None, period=None, basis=None,
         note="노르웨이 국부펀드(NBIM)를 운용하는 노르웨이은행의 13F입니다. 세계 최대 국부펀드입니다."),
    dict(id="ark", ko="캐시 우드", en="Cathie Wood", fund="ARK Investment Management",
         short="ARK", cik="0001697748", cagr=None, period=None, basis=None,
         note="캐시 우드가 이끄는 ARK 인베스트의 13F입니다. ETF 운용사라 보유 종목이 많습니다."),
    dict(id="oaktree", ko="하워드 막스", en="Howard Marks", fund="Oaktree Capital Management",
         short="Oaktree", cik="0000949509", cagr=None, period=None, basis=None,
         note="하워드 막스가 공동 창업한 오크트리의 13F입니다. 최근 분기가 13F-NT로 접수되면 직전 13F-HR을 보여 줍니다."),
    # ── 2026-12-17 추가: 행동주의·유명 헤지펀드·가치투자 (SEC CIK 검증) ─────────
    dict(id="elliott", ko="폴 싱어", en="Paul Singer", fund="Elliott Investment Management",
         short="Elliott", cik="0001791786", cagr=None, period=None, basis=None,
         note="행동주의 투자로 유명한 엘리엇의 13F입니다. 13D 공시로 이사진 교체·매각 압박을 거는 경우가 많습니다."),
    dict(id="starboard", ko="제프 스미스", en="Jeff Smith", fund="Starboard Value",
         short="Starboard", cik="0001517137", cagr=None, period=None, basis=None,
         note="행동주의 펀드 스타보드 밸류의 13F입니다."),
    dict(id="valueact", ko="메이슨 모르핏", en="Mason Morfit", fund="ValueAct Capital",
         short="ValueAct", cik="0001418814", cagr=None, period=None, basis=None,
         note="가치 투자·행동주의 펀드 밸류액트의 13F입니다."),
    dict(id="trian", ko="넬슨 펠츠", en="Nelson Peltz", fund="Trian Fund Management",
         short="Trian", cik="0001345471", cagr=None, period=None, basis=None,
         note="넬슨 펠츠가 이끄는 행동주의 펀드 트라이언의 13F입니다."),
    dict(id="eminence", ko="리키 샌들러", en="Ricky Sandler", fund="Eminence Capital",
         short="Eminence", cik="0001107310", cagr=None, period=None, basis=None, note=None),
    dict(id="maverick", ko="리 아이인슬리", en="Lee Ainslie", fund="Maverick Capital",
         short="Maverick", cik="0000934639", cagr=None, period=None, basis=None, note=None),
    dict(id="hillhouse", ko="장레이", en="Zhang Lei", fund="HHLR Advisors (Hillhouse)",
         short="Hillhouse", cik="0001762304", cagr=None, period=None, basis=None,
         note="장레이의 하이화/힐하우스(HHLR 어드바이저스)의 미국 주식 13F입니다."),
    dict(id="whalerock", ko="알렉스 사세르도테", en="Alex Sacerdote", fund="Whale Rock Capital",
         short="Whale Rock", cik="0001387322", cagr=None, period=None, basis=None,
         note="기술주 집중 헤지펀드 웨일록 캐피털의 13F입니다."),
    dict(id="d1", ko="댄 선드하임", en="Dan Sundheim", fund="D1 Capital Partners",
         short="D1 Capital", cik="0001747057", cagr=None, period=None, basis=None, note=None),
    dict(id="altimeter", ko="브래드 거스트너", en="Brad Gerstner", fund="Altimeter Capital",
         short="Altimeter", cik="0001541617", cagr=None, period=None, basis=None,
         note="기술주 장기 투자로 유명한 알티미터 캐피털의 13F입니다."),
    dict(id="twosigma", ko="존 오버덱·데이비드 시겔", en="John Overdeck & David Siegel", fund="Two Sigma Investments",
         short="Two Sigma", cik="0001179392", cagr=None, period=None, basis=None,
         note="퀀트 헤지펀드 투 시그마의 13F입니다. 보유 종목이 수천 개라 상위 종목만 보여 줍니다."),
    dict(id="aqr", ko="클리프 애스니스", en="Cliff Asness", fund="AQR Capital Management",
         short="AQR", cik="0001167557", cagr=None, period=None, basis=None,
         note="팩터 투자로 유명한 AQR의 13F입니다."),
    dict(id="marshallwace", ko="폴 마셜", en="Paul Marshall", fund="Marshall Wace",
         short="Marshall Wace", cik="0001318757", cagr=None, period=None, basis=None, note=None),
    dict(id="deshaw", ko="D. E. 쇼", en="D. E. Shaw", fund="D. E. Shaw & Co.",
         short="D.E. Shaw", cik="0001009207", cagr=None, period=None, basis=None,
         note="퀀트 헤지펀드 D. E. 쇼의 13F입니다."),
    dict(id="man_group", ko="맨 그룹", en="Man Group", fund="Man Group plc",
         short="Man Group", cik="0001637460", cagr=None, period=None, basis=None, note=None),
    dict(id="balyasny", ko="드미트리 발랴스니", en="Dmitry Balyasny", fund="Balyasny Asset Management",
         short="Balyasny", cik="0001218710", cagr=None, period=None, basis=None, note=None),
    dict(id="pointstate", ko="잭 슈라이버", en="Zach Schreiber", fund="PointState Capital",
         short="PointState", cik="0001509842", cagr=None, period=None, basis=None, note=None),
    dict(id="sculptor", ko="스컬프터 캐피털", en="Sculptor Capital", fund="Sculptor Capital",
         short="Sculptor", cik="0001054587", cagr=None, period=None, basis=None, note=None),
    dict(id="sachemhead", ko="스콧 퍼거슨", en="Scott Ferguson", fund="Sachem Head Capital",
         short="Sachem Head", cik="0001582090", cagr=None, period=None, basis=None, note=None),
    dict(id="corvex", ko="키스 마이스터", en="Keith Meister", fund="Corvex Management",
         short="Corvex", cik="0001535472", cagr=None, period=None, basis=None, note=None),
    dict(id="jana", ko="배리 로젠스타인", en="Barry Rosenstein", fund="JANA Partners",
         short="JANA", cik="0001998597", cagr=None, period=None, basis=None,
         note="행동주의 펀드 JANA 파트너스의 13F입니다."),
    dict(id="landbuildings", ko="조너선 리트", en="Jonathan Litt", fund="Land & Buildings",
         short="Land & Buildings", cik="0001536520", cagr=None, period=None, basis=None,
         note="부동산·REIT 행동주의 펀드 랜드&빌딩스의 13F입니다."),
    dict(id="barington", ko="제임스 미타로톤다", en="James Mitarotonda", fund="Barington Capital",
         short="Barington", cik="0000887762", cagr=None, period=None, basis=None, note=None),
    dict(id="paulson", ko="존 폴슨", en="John Paulson", fund="Paulson & Co.",
         short="Paulson", cik="0001035674", cagr=None, period=None, basis=None,
         note="2007년 서브프라임 공매도로 유명한 존 폴슨의 13F입니다."),
    dict(id="southeastern", ko="메이슨 호킨스", en="Mason Hawkins", fund="Southeastern Asset Management",
         short="Longleaf", cik="0000807985", cagr=None, period=None, basis=None,
         note="롱리프 펀드를 운용하는 사우스이스턴 자산운용의 13F입니다."),
    dict(id="chou", ko="프랜시스 추", en="Francis Chou", fund="Chou Associates",
         short="Chou", cik="0001389403", cagr=None, period=None, basis=None, note=None),
    dict(id="semper", ko="크리스토퍼 블룸스트랜", en="Christopher Bloomstran", fund="Semper Augustus",
         short="Semper Augustus", cik="0001115373", cagr=None, period=None, basis=None, note=None),
    dict(id="firsteagle", ko="퍼스트 이글", en="First Eagle Investment Management", fund="First Eagle",
         short="First Eagle", cik="0001325447", cagr=None, period=None, basis=None, note=None),
    dict(id="akre", ko="척 에이커", en="Chuck Akre", fund="Akre Capital Management",
         short="Akre", cik="0001112520", cagr=None, period=None, basis=None,
         note="'에이커 방식'으로 불리는 장기 복리 투자로 유명한 에이커 캐피털의 13F입니다."),
    dict(id="fairfax", ko="프렘 왓사", en="Prem Watsa", fund="Fairfax Financial",
         short="Fairfax", cik="0000915191", cagr=None, period=None, basis=None,
         note="'캐나다의 버핏' 프렘 왓사가 이끄는 페어팩스의 13F입니다."),
    dict(id="fisher", ko="켄 피셔", en="Ken Fisher", fund="Fisher Asset Management",
         short="Fisher", cik="0000850529", cagr=None, period=None, basis=None, note=None),
    dict(id="harris", ko="해리스 어소시에이츠 (오크마크)", en="Harris Associates (Oakmark)", fund="Harris Associates",
         short="Oakmark", cik="0000813917", cagr=None, period=None, basis=None,
         note="오크마크 펀드를 운용하는 해리스 어소시에이츠의 13F입니다."),
    dict(id="markel", ko="톰 게이너", en="Tom Gayner", fund="Markel Group",
         short="Markel", cik="0001096343", cagr=None, period=None, basis=None, note=None),
    dict(id="gotham", ko="조엘 그린블랫", en="Joel Greenblatt", fund="Gotham Asset Management",
         short="Gotham", cik="0001510387", cagr=None, period=None, basis=None,
         note="『주식시장에서 살아남는 법』의 조엘 그린블랫이 이끄는 고담의 13F입니다."),
    dict(id="millervalue", ko="빌 밀러", en="Bill Miller", fund="Miller Value Partners",
         short="Miller Value", cik="0001135778", cagr=None, period=None, basis=None,
         note="S&P500을 15년 연속 이긴 빌 밀러의 밀러 밸류 파트너스 13F입니다."),
    dict(id="fairholme", ko="브루스 버코위츠", en="Bruce Berkowitz", fund="Fairholme Capital",
         short="Fairholme", cik="0001056831", cagr=None, period=None, basis=None, note=None),
    dict(id="smead", ko="빌 스미드", en="Bill Smead", fund="Smead Capital Management",
         short="Smead", cik="0001427008", cagr=None, period=None, basis=None, note=None),
    dict(id="davis", ko="데이비스 어드바이저스", en="Davis Selected Advisers", fund="Davis Selected Advisers",
         short="Davis", cik="0001036325", cagr=None, period=None, basis=None, note=None),
    dict(id="tweedy", ko="트위디 브라운", en="Tweedy, Browne Co.", fund="Tweedy, Browne Co.",
         short="Tweedy Browne", cik="0000732905", cagr=None, period=None, basis=None, note=None),
    dict(id="artisan", ko="아티잔 파트너스", en="Artisan Partners", fund="Artisan Partners LP",
         short="Artisan", cik="0001466153", cagr=None, period=None, basis=None, note=None),
    dict(id="lsv", ko="LSV 자산운용", en="LSV Asset Management", fund="LSV Asset Management",
         short="LSV", cik="0001050470", cagr=None, period=None, basis=None, note=None),
    dict(id="pzena", ko="프제나", en="Pzena Investment Management", fund="Pzena Investment Management",
         short="Pzena", cik="0001027796", cagr=None, period=None, basis=None, note=None),
    dict(id="brandes", ko="브랜디스", en="Brandes Investment Partners", fund="Brandes Investment Partners",
         short="Brandes", cik="0001015079", cagr=None, period=None, basis=None, note=None),
    dict(id="causeway", ko="코즈웨이 캐피털", en="Causeway Capital Management", fund="Causeway Capital",
         short="Causeway", cik="0001165797", cagr=None, period=None, basis=None, note=None),
    dict(id="cppib", ko="캐나다연금투자위원회", en="CPP Investments", fund="Canada Pension Plan Investment Board",
         short="CPPIB", cik="0001283718", cagr=None, period=None, basis=None,
         note="캐나다 국민연금(CPPIB)의 미국 상장주식 13F입니다."),
    dict(id="temasek", ko="테마섹", en="Temasek Holdings", fund="Temasek Holdings",
         short="Temasek", cik="0001021944", cagr=None, period=None, basis=None,
         note="싱가포르 국부펀드 테마섹의 미국 상장주식 13F입니다."),
    dict(id="harvard", ko="하버드 매니지먼트", en="Harvard Management", fund="Harvard Management Company",
         short="Harvard", cik="0001082621", cagr=None, period=None, basis=None,
         note="하버드 대학 기금을 운용하는 하버드 매니지먼트의 13F입니다."),
    dict(id="mubadala", ko="무바달라", en="Mubadala Investment", fund="Mubadala Investment Co.",
         short="Mubadala", cik="0001704268", cagr=None, period=None, basis=None,
         note="아랍에미리트 국부펀드 무바달라의 미국 상장주식 13F입니다."),
    dict(id="selectequity", ko="셀렉트 에쿼티 그룹", en="Select Equity Group", fund="Select Equity Group",
         short="Select Equity", cik="0001592643", cagr=None, period=None, basis=None, note=None),
    dict(id="kic", ko="한국투자공사", en="Korea Investment Corporation", fund="Korea Investment Corporation",
         short="KIC", cik="0001441689", cagr=None, period=None, basis=None,
         note="한국투자공사(KIC)가 미국 SEC에 제출하는 13F입니다. 국내 자산은 포함되지 않습니다."),
    dict(id="scion", ko="마이클 버리", en="Michael Burry", fund="Scion Asset Management",
         short="Scion", cik="0001649339", cagr=None, period=None, basis=None,
         note="『빅 쇼트』의 마이클 버리가 이끄는 시온 자산운용의 13F입니다. 공시 시점이 다른 구루보다 이른 분기일 수 있습니다."),
]


# ---------------------------------------------------------------------------
# HTTP
# ---------------------------------------------------------------------------
def _fetch(url: str, binary: bool = False, retries: int = 3, max_age: float | None = None):
    """SEC/외부 문서를 받아 캐시한다.

    max_age 가 주어지면 캐시 파일의 나이가 그 초를 넘었을 때 다시 받는다
    (제출목록·index.json 처럼 바뀌는 문서). None 이면 영구 캐시(공시 원문 XML).
    """
    global _last_request
    os.makedirs(CACHE, exist_ok=True)
    key = re.sub(r"[^A-Za-z0-9._-]+", "_", url)[-180:]
    path = os.path.join(CACHE, key)
    if os.path.exists(path) and os.path.getsize(path) > 0:
        if max_age is None or (time.time() - os.path.getmtime(path)) < max_age:
            with open(path, "rb") as f:
                data = f.read()
            return data if binary else data.decode("utf-8", "replace")
    wait = RATE_LIMIT - (time.time() - _last_request)
    if wait > 0:
        time.sleep(wait)
    last_err = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT,
                                                       "Accept-Encoding": "gzip, deflate",
                                                       "Accept": "*/*"})
            with urllib.request.urlopen(req, timeout=60) as r:
                data = r.read()
                if data[:2] == b"\x1f\x8b":
                    data = gzip.decompress(data)
            _last_request = time.time()
            with open(path, "wb") as f:
                f.write(data)
            return data if binary else data.decode("utf-8", "replace")
        except Exception as e:  # noqa: BLE001
            last_err = e
            time.sleep(1.5 * (attempt + 1))
    msg = f"SEC 요청 실패: {url} ({last_err})"
    WARNINGS.append(msg)
    raise RuntimeError(msg)


def sec_json(url: str, max_age: float | None = CACHE_TTL):
    return json.loads(_fetch(url, max_age=max_age))


# ---------------------------------------------------------------------------
# 13F
# ---------------------------------------------------------------------------
def _strip_ns(tag: str) -> str:
    return tag.split("}")[-1]


def list_13f(cik: str):
    """제출된 13F 목록(최신순)."""
    d = sec_json(f"https://data.sec.gov/submissions/CIK{cik}.json")
    f = d["filings"]["recent"]
    rows = []
    for i, form in enumerate(f["form"]):
        if form.startswith("13F-HR"):
            rows.append(dict(form=form, filingDate=f["filingDate"][i], reportDate=f["reportDate"][i],
                             accession=f["accessionNumber"][i], primaryDoc=f["primaryDocument"][i]))
    rows.sort(key=lambda r: (r["reportDate"], r["filingDate"]), reverse=True)
    return d.get("name", ""), rows


_INFO_XML_CACHE: dict[str, list] = {}


def holdings_for(filing: dict) -> list[dict]:
    """13F-HR 공시의 information table XML을 찾아 보유 종목을 파싱한다."""
    acc = filing["accession"]
    key = acc
    if key in _INFO_XML_CACHE:
        return _INFO_XML_CACHE[key]
    acc_nodash = acc.replace("-", "")
    cik_int = str(int(filing["cik"]))
    index_url = f"https://www.sec.gov/Archives/edgar/data/{cik_int}/{acc_nodash}/index.json"
    idx = sec_json(index_url)  # 최근 공시에 새 파일이 붙을 수 있어 TTL 캐시
    items = idx["directory"]["item"]
    xml_names = [it["name"] for it in items if it["name"].lower().endswith(".xml")]
    rows: list[dict] = []
    for name in xml_names:
        if name == "primary_doc.xml":
            continue
        url = f"https://www.sec.gov/Archives/edgar/data/{cik_int}/{acc_nodash}/{name}"
        try:
            raw = _fetch(url)  # 공시 원문 XML — 영구 캐시
        except RuntimeError:
            continue
        if "informationTable" not in raw:
            continue
        try:
            root = ET.fromstring(raw)
        except ET.ParseError:
            continue
        for node in root.iter():
            if _strip_ns(node.tag) != "infoTable":
                continue
            rec = {}
            for child in node.iter():
                t = _strip_ns(child.tag)
                if t in ("nameOfIssuer", "titleOfClass", "cusip", "value",
                         "sshPrnamt", "sshPrnamtType", "putCall", "investmentDiscretion"):
                    rec[t] = (child.text or "").strip()
            if rec.get("cusip") and rec["cusip"].strip("0") != "":
                try:
                    rec["value"] = int(float(rec.get("value", "0") or 0))
                except ValueError:
                    rec["value"] = 0
                try:
                    rec["sshPrnamt"] = int(float(rec.get("sshPrnamt", "0") or 0))
                except ValueError:
                    rec["sshPrnamt"] = 0
                # 13F-NT 대용으로 내는 'NA/000000000/0' 자리표시 행은 버린다.
                if rec["value"] > 0 or rec["sshPrnamt"] > 0:
                    rows.append(rec)
        if rows:
            break
    _INFO_XML_CACHE[key] = rows
    return rows


def _fmt_usd(v: float) -> str:
    if v >= 1e9:
        return f"${v/1e9:,.1f}B"
    if v >= 1e6:
        return f"${v/1e6:,.0f}M"
    return f"${v:,.0f}"


def _aggregate(rows: list[dict]) -> dict:
    """같은 CUSIP(+put/call) 라인을 합산."""
    agg: dict[tuple, dict] = {}
    for r in rows:
        k = (r["cusip"], r.get("putCall", ""))
        cur = agg.get(k)
        if cur is None:
            agg[k] = dict(cusip=r["cusip"], issuer=r["nameOfIssuer"],
                          titleOfClass=r.get("titleOfClass", ""), putCall=r.get("putCall", ""),
                          value=r["value"], shares=r["sshPrnamt"], shareType=r.get("sshPrnamtType", "SH"))
        else:
            cur["value"] += r["value"]
            if r.get("sshPrnamtType", "SH") == cur["shareType"]:
                cur["shares"] += r["sshPrnamt"]
    return agg


def _median_implied_price(agg: dict) -> float | None:
    """상위 20개 종목의 보고 가액 ÷ 주식수(= 분기말 주가) 중앙값."""
    prices = []
    for a in sorted(agg.values(), key=lambda x: -x["value"])[:20]:
        if not a.get("putCall") and a["shares"] > 0 and a["value"] > 0:
            prices.append(a["value"] / a["shares"])
    if not prices:
        return None
    prices.sort()
    return prices[len(prices) // 2]


def _normalize_quarter(filing: dict, rows: list[dict]) -> dict | None:
    """information table 행을 한 분기 집계로 바꾼다.

    일부 제출인은 13F 가액을 천 달러 단위로 적는다(2023년 이전 전부, 이후에도 간간이).
    가액÷주식수가 분기말 주가여야 하므로, 상위 종목 중앙값이 $2 미만이면 천 달러 단위로 보고
    가액만 1000배 보정한다(주식 수는 그대로).
    """
    agg = _aggregate(rows)
    total = sum(a["value"] for a in agg.values())
    if total <= 0:
        return None
    med = _median_implied_price(agg)
    if med is not None and med < 2.0:
        for a in agg.values():
            a["value"] *= 1000
        total = sum(a["value"] for a in agg.values())
    return dict(filing=filing, agg=agg, total=total)


def _quarter_history(g: dict, limit: int = HISTORY_QUARTERS) -> list[dict]:
    """최신순으로 limit 개 분기의 13F 집계를 모은다(같은 보고일 수정본은 최신 제출만)."""
    try:
        _name, filings = list_13f(g["cik"])
    except RuntimeError:
        return []
    quarters: list[dict] = []
    seen_dates: set[str] = set()
    for f in filings[: max(limit * 3, 12)]:
        rd = f["reportDate"]
        if rd in seen_dates:
            continue
        try:
            rows = holdings_for(dict(f, cik=g["cik"]))
        except RuntimeError:
            continue
        if not rows:
            continue
        q = _normalize_quarter(f, rows)
        if q is None:
            continue
        quarters.append(q)
        seen_dates.add(rd)
        if len(quarters) >= limit:
            break
    return quarters


def _est_avg_price(key: tuple, chrono: list[dict]) -> float | None:
    """최근 분기 13F 보고 가액/주식수(분기말 시세)로 예상 평균 매입단가를 추정한다.

    · 분기별 보고 가액 ÷ 주식수 = 그 분기말 주가(13F 평가 기준).
    · 직전 분기보다 늘어난 주식 수만 그 분기말 가격으로 샀다고 보고 가중평균한다.
    · 액면분할(주식 수가 1.5배 이상 늘었는데 가액은 비슷)은 매수로 세지 않는다.
    · 창 안(기본 6분기)에 이미 갖고 있던 주식은 첫 분기의 주가로 취득한 것으로 본다(추정).
    """
    added = cost = prev_sh = prev_val = 0.0
    for i, q in enumerate(chrono):
        a = q["agg"].get(key)
        sh = float(a["shares"]) if a else 0.0
        val = float(a["value"]) if a else 0.0
        px = val / sh if sh > 0 and val > 0 else None
        if i == 0:
            add = sh
        else:
            split = prev_sh > 0 and sh >= prev_sh * 1.5 and prev_val > 0 and 0.6 <= (val / prev_val) <= 1.5
            add = 0.0 if split else max(0.0, sh - prev_sh)
        if add > 0 and px:
            cost += add * px
            added += add
        prev_sh, prev_val = sh, val
    return (cost / added) if added > 0 else None


def build_guru(g: dict) -> dict:
    out = dict(id=g["id"], nameKo=g["ko"], nameEn=g["en"], fund=g["fund"], fundShort=g["short"],
               cagr=g["cagr"], cagrPeriod=g["period"], cagrBasis=g["basis"],
               note=g["note"], cik=g["cik"], reportDate=None, filingDate=None,
               accession=None, formType=None, totalValue=None, positionCount=0,
               holdings=[], quarters=[], history=[], no13f=False, dataNote=None)

    if not g["cik"]:
        out["no13f"] = True
        out["dataNote"] = g["note"] or "현재 13F 공시가 없습니다."
        return out

    quarters = _quarter_history(g, HISTORY_QUARTERS)
    if not quarters:
        out["no13f"] = True
        out["dataNote"] = "SEC에 13F-HR information table이 있는 공시가 없습니다."
        return out

    cur = quarters[0]
    prev = quarters[1] if len(quarters) > 1 else None
    f, agg, total = cur["filing"], cur["agg"], cur["total"]
    prev_agg = prev["agg"] if prev else {}
    chrono = list(reversed(quarters))  # 오래된 분기 → 최신 분기
    report_dates = [q["filing"]["reportDate"] for q in chrono]

    holdings = []
    for (cusip, putcall), a in agg.items():
        w = a["value"] / total if total else 0
        p = prev_agg.get((cusip, putcall))
        if p is None:
            change, shares_prev, delta = "new", 0, None
        else:
            shares_prev = p["shares"]
            if a["shares"] > shares_prev * 1.001:
                change = "increase"
            elif a["shares"] < shares_prev * 0.999:
                change = "decrease"
            else:
                change = "unchanged"
            delta = (a["shares"] - shares_prev) / shares_prev if shares_prev else None
        # 분기별 비중 추이(오래된 분기 → 최신 분기, 0 = 그 분기에 없었음)
        trend = []
        for q in chrono:
            qa = q["agg"].get((cusip, putcall))
            trend.append(round(qa["value"] / q["total"], 4) if qa and q["total"] else 0)
        est = _est_avg_price((cusip, putcall), chrono)
        holdings.append(dict(
            cusip=cusip, issuer=a["issuer"], titleOfClass=a["titleOfClass"],
            option=a["putCall"] or None, value=a["value"], shares=a["shares"],
            weight=round(w, 5), change=change, prevShares=shares_prev,
            sharesDelta=None if delta is None else round(delta, 4),
            trend=trend,
            estAvg=None if est is None else round(est, 2),
        ))
    holdings.sort(key=lambda h: h["value"], reverse=True)

    # 분기별 주식수·가액(오래된 분기 → 최신). 시세(주식분할 보정)를 받은 뒤 apply_market_data 에서
    # 예상 평균 매입단가를 다시 계산한다. 저장 전에 지운다.
    qhist = {}
    for h in holdings[:30]:
        key = (h["cusip"], h["option"] or "")
        qhist[f"{h['cusip']}|{h['option'] or ''}"] = [
            [int((q["agg"].get(key) or {}).get("shares", 0)), int((q["agg"].get(key) or {}).get("value", 0))]
            for q in chrono
        ]
    out["_qhist"] = qhist

    # 전 분기 대비 완전 청산 종목
    sold = []
    for (cusip, putcall), p in prev_agg.items():
        if (cusip, putcall) in agg:
            continue
        sold.append(dict(cusip=cusip, issuer=p["issuer"], titleOfClass=p["titleOfClass"],
                         option=p["putCall"] or None, prevValue=p["value"], prevShares=p["shares"]))
    sold.sort(key=lambda s: s["prevValue"], reverse=True)

    out.update(
        reportDate=f["reportDate"], filingDate=f["filingDate"], accession=f["accession"],
        formType=f["form"],
        totalValue=total, totalValueLabel=_fmt_usd(total), positionCount=len(holdings),
        holdings=holdings, soldOut=sold,
        prevReportDate=prev["filing"]["reportDate"] if prev else None,
        quarters=report_dates,
        history=[dict(d=q["filing"]["reportDate"], v=round(q["total"]),
                      n=len(q["agg"])) for q in chrono],
    )
    if f["reportDate"] < "2026-09-30":
        out["dataNote"] = (f"최근 분기 13F가 13F-NT(보유내역 타사 제출)이거나 아직 없어, "
                           f"마지막 13F-HR인 {f['reportDate']} 기준 데이터를 표시합니다.")
    return out


# ---------------------------------------------------------------------------
# CUSIP → 티커 (OpenFIGI) + 시세 (Yahoo Finance spark)
# ---------------------------------------------------------------------------
US_EXCH_CODES = {"US", "UN", "UW", "UA", "UC", "UD", "UQ", "UP", "UB", "MM", "MF", "MU"}
_TICKER_RE = re.compile(r"^[A-Z][A-Z0-9.\-]{0,6}$")


def _pick_us_ticker(data: list[dict]) -> str | None:
    """OpenFIGI 응답에서 미국 상장 티커를 고른다(독일 거래소 J4D 같은 티커는 제외).

    일부 미국 티커는 응답에 `KVUE*` 처럼 별표가 붙어 오므로 떼어 낸다.
    """
    best = None
    for d in data or []:
        if d.get("marketSector") != "Equity":
            continue
        if d.get("exchCode") not in US_EXCH_CODES:
            continue
        tick = str(d.get("ticker") or "").upper().replace("/", "-").rstrip("*").strip()
        if not _TICKER_RE.match(tick):
            continue
        if d.get("exchCode") == "US":
            return tick
        best = best or tick
    return best


def cusip_to_ticker(cusips: list[str]) -> dict[str, str]:
    """OpenFIGI 무료 API(v3/mapping, 키 없이 10건/요청·25요청/분)로 미국 상장 티커를 찾는다."""
    out: dict[str, str] = {}
    cache_path = os.path.join(CACHE, "cusip_ticker.json")
    if os.path.exists(cache_path):
        with open(cache_path) as f:
            out = json.load(f)
    # 예전 캐시에 남은 잘못된 티커(별표 붙은 것 등)는 지우고 다시 찾는다.
    for c in list(out):
        t = out[c]
        if t and not _TICKER_RE.match(str(t)):
            out.pop(c, None)
    todo = [c for c in cusips if c not in out]
    for i in range(0, len(todo), 10):
        batch = todo[i:i + 10]
        body = json.dumps([{"idType": "ID_CUSIP", "idValue": c} for c in batch]).encode()
        req = urllib.request.Request("https://api.openfigi.com/v3/mapping", data=body,
                                     headers={"Content-Type": "application/json",
                                              "User-Agent": USER_AGENT})
        try:
            with urllib.request.urlopen(req, timeout=45) as r:
                res = json.loads(r.read())
        except Exception as e:  # noqa: BLE001
            WARNINGS.append(f"OpenFIGI 조회 실패({batch[:2]}…): {e}")
            time.sleep(2)
            continue
        for c, item in zip(batch, res):
            tick = _pick_us_ticker(item.get("data", []) or [])
            # 못 찾은 CUSIP 은 빈 문자열로 두어 같은 CUSIP을 매번 다시 묻지 않는다.
            out[c] = tick or ""
        with open(cache_path, "w") as f:
            json.dump(out, f, indent=0)
        time.sleep(2.6 if i + 10 < len(todo) else 0)
    return {c: t for c, t in out.items() if t}


def add_tickers(gurus: list[dict], top_n: int = TICKER_TOP_N) -> dict[str, str]:
    cusips = []
    for g in gurus:
        for h in g.get("holdings", [])[:top_n]:
            cusips.append(h["cusip"])
    mapping = cusip_to_ticker(sorted(set(cusips)))
    for g in gurus:
        for h in g.get("holdings", []):
            t = mapping.get(h["cusip"])
            if t:
                h["ticker"] = t
    return mapping


def yahoo_spark(tickers: list[str], span: str = "2y") -> dict[str, dict | None]:
    """Yahoo spark 배치(최대 20종목/요청)로 일별 종가 시계열과 최근가를 받는다.

    같은 날 다시 실행하면 `.sec-cache/spark_{날짜}.json` 을 재사용한다.
    """
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    cache_path = os.path.join(CACHE, f"spark_{today}_{span}.json")
    cache: dict = {}
    if os.path.exists(cache_path):
        try:
            cache = json.load(open(cache_path))
        except Exception:  # noqa: BLE001
            cache = {}
    missing = [t for t in tickers if t not in cache]
    for i in range(0, len(missing), 20):
        batch = missing[i:i + 20]
        url = ("https://query1.finance.yahoo.com/v8/finance/spark?symbols=" + ",".join(batch)
               + f"&range={span}&interval=1d")
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=45) as r:
                data = json.loads(r.read())
        except Exception as e:  # noqa: BLE001
            WARNINGS.append(f"Yahoo spark 조회 실패({batch[:2]}…): {e}")
            time.sleep(1.5)
            continue
        for t in batch:
            d = data.get(t)
            if not d or not d.get("timestamp") or not d.get("close"):
                cache[t] = None
                continue
            series = {}
            for ts, c in zip(d["timestamp"], d["close"]):
                if c is None:
                    continue
                day = datetime.fromtimestamp(ts, tz=timezone.utc).strftime("%Y-%m-%d")
                series[day] = round(float(c), 4)
            last = d.get("fulldayPrice")
            if not isinstance(last, (int, float)) or not last:
                vals = [c for c in d["close"] if c is not None]
                last = vals[-1] if vals else None
            cache[t] = {"series": series,
                        "price": round(float(last), 4) if last else None,
                        "date": max(series) if series else None}
        if (i // 20) % 10 == 9:
            with open(cache_path, "w") as f:
                json.dump(cache, f)
        if i + 20 < len(missing):
            time.sleep(0.35)
    with open(cache_path, "w") as f:
        json.dump(cache, f)
    return cache


def _shift_months(date_str: str, months: int) -> str:
    y, m, d = map(int, date_str.split("-"))
    m2 = m + months
    y += (m2 - 1) // 12
    m2 = (m2 - 1) % 12 + 1
    d2 = min(d, calendar.monthrange(y, m2)[1])
    return date(y, m2, d2).isoformat()


class _Series:
    """spark 시계열을 날짜 이진탐색으로 조회하는 래퍼."""

    def __init__(self, entry: dict | None):
        s = (entry or {}).get("series") or {}
        self.days = sorted(s)
        self.closes = [s[d] for d in self.days]

    def close_on_or_before(self, d: str):
        i = bisect_right(self.days, d) - 1
        return self.closes[i] if i >= 0 else None


def _est_avg_price_norm(qhist: list, dates: list[str], series: _Series | None) -> float | None:
    """주식분할을 보정한 예상 평균 매입단가.

    Yahoo 종가(series)는 분할 조정 가격이라, 분기말 13F 가액÷주식수(당시 주가)와
    정수배 차이(2·3·10배…)가 나면 그 분기가 분할 전 주식 수로 보고된 것으로 보고
    주식 수는 그 배수만큼 곱하고 주가는 나눠 최신 주식 수 기준으로 맞춘다.
    최신 분기의 보정 주가가 시장 종가와 크게 어긋나면(잘못된 보고) 추정을 포기한다.
    """
    prices: list[tuple[float, float | None]] = []
    for i, (sh, val) in enumerate(qhist):
        if sh > 0 and val > 0:
            imp = val / sh
            factor = 1.0
            if series is not None and i < len(dates):
                m = series.close_on_or_before(dates[i])
                if m and m > 0:
                    r = imp / m
                    if r >= 1.6:
                        n = round(r)
                        if n >= 2 and abs(r - n) / n <= 0.03:
                            factor = float(n)
                    elif 0 < r <= 0.625:
                        n = round(1 / r)
                        if n >= 2 and abs((1 / r) - n) / n <= 0.03:
                            factor = 1.0 / n
            prices.append((sh * factor, imp / factor))
        else:
            prices.append((0.0, None))
    # 최신 분기 13F 가격이 시장 가격과 너무 다르면 이상한 보고 → 추정하지 않는다.
    _last_sh, last_px = prices[-1] if prices else (0.0, None)
    if series is not None and last_px is not None and dates:
        m = series.close_on_or_before(dates[-1])
        if m and m > 0 and not (0.35 <= (last_px / m) <= 2.8):
            return None
    added = cost = prev_sh = 0.0
    for i, (sh, px) in enumerate(prices):
        add = sh if i == 0 else max(0.0, sh - prev_sh)
        if add > 0 and px:
            cost += add * px
            added += add
        prev_sh = sh
    return (cost / added) if added > 0 else None


def apply_market_data(gurus: list[dict], spark: dict) -> None:
    """현재가·예상 평단가 괴리율(premiumPct)과 13F 계산 수익률을 붙인다."""
    ser = {t: _Series(e) for t, e in spark.items() if e}
    # 1) 예상 평단가(분할 보정) + 현재가 + 괴리율
    for g in gurus:
        qhist_all = g.pop("_qhist", None) or {}
        dates = g.get("quarters") or []
        for h in g.get("holdings", []):
            t = h.get("ticker")
            s = ser.get(t) if t else None
            key = f"{h['cusip']}|{h.get('option') or ''}"
            qh = qhist_all.get(key)
            if qh:
                est = _est_avg_price_norm(qh, dates, s)
                h["estAvg"] = None if est is None else round(est, 2)
            e = spark.get(t) if t else None
            if not e:
                continue
            px = e.get("price")
            if not px:
                continue
            h["price"] = round(px, 2)
            if h.get("estAvg"):
                h["premiumPct"] = round((px / h["estAvg"] - 1) * 100, 1)

    # 2) 13F 보유 종목 가격 변동으로 구한 '13F 계산 수익률'
    def weighted(g: dict, base_date: str, end_date: str, top_n: int):
        num = den = 0.0
        for h in g["holdings"][:top_n]:
            t = h.get("ticker")
            s = ser.get(t) if t else None
            if not s:
                continue
            a = s.close_on_or_before(base_date)
            b = s.close_on_or_before(end_date)
            if not a or not b:
                continue
            num += h["weight"] * (b / a - 1)
            den += h["weight"]
        if den <= 0:
            return None, 0.0
        return num / den, den

    covered = 0
    for g in gurus:
        if not g.get("holdings") or not g.get("reportDate"):
            continue
        covered += 1
        end = g["reportDate"]
        q_base = g.get("prevReportDate") or _shift_months(end, -3)
        y_base = _shift_months(end, -12)
        y, cov_y = weighted(g, y_base, end, TICKER_TOP_N)
        q, cov_q = weighted(g, q_base, end, TICKER_TOP_N)
        g["return13f"] = {
            "oneYear": None if y is None else round(y * 100, 1),
            "quarter": None if q is None else round(q * 100, 1),
            "coverageOneYear": round(cov_y, 3),
            "coverageQuarter": round(cov_q, 3),
            "method": "분기말 13F 상위 보유 종목을 금액 비중으로 가중한 가격 수익률(배당 재투자 조정)",
        }
    print(f"  · 13F 수익률 계산: {covered}명", flush=True)


# ---------------------------------------------------------------------------
# 화면용 파생 데이터
# ---------------------------------------------------------------------------
def build_consensus(gurus: list[dict]) -> list[dict]:
    """여러 구루가 같은 분기에 함께 산 종목(신규/확대)."""
    book: dict[str, dict] = {}
    for g in gurus:
        if not g.get("holdings"):
            continue
        for h in g["holdings"]:
            if h.get("option"):
                continue
            if h["change"] not in ("new", "increase"):
                continue
            key = h["cusip"]
            e = book.setdefault(key, dict(cusip=key, issuer=h["issuer"], ticker=h.get("ticker"),
                                          titleOfClass=h["titleOfClass"], buyers=[], sellers=[],
                                          totalValue=0))
            e["buyers"].append(dict(guruId=g["id"], nameKo=g["nameKo"], fundShort=g["fundShort"],
                                    weight=h["weight"], change=h["change"],
                                    sharesDelta=h.get("sharesDelta"), value=h["value"]))
            e["totalValue"] += h["value"]
    # 매도한 구루도 표시
    for g in gurus:
        for h in g.get("holdings", []) + g.get("soldOut", []):
            if h.get("option"):
                continue
            if h.get("change") in ("decrease",) or ("prevValue" in h):
                e = book.get(h["cusip"])
                if e:
                    e["sellers"].append(dict(guruId=g["id"], nameKo=g["nameKo"], fundShort=g["fundShort"],
                                             weight=h.get("weight", 0),
                                             change=h.get("change", "sold")))

    out = []
    for e in book.values():
        buyers = sorted(e["buyers"], key=lambda b: b["value"], reverse=True)
        out.append(dict(cusip=e["cusip"], issuer=e["issuer"], ticker=e["ticker"],
                        titleOfClass=e["titleOfClass"], buyerCount=len(buyers),
                        buyers=buyers, sellers=e["sellers"], totalValue=e["totalValue"],
                        totalValueLabel=_fmt_usd(e["totalValue"])))
    out.sort(key=lambda e: (e["buyerCount"], e["totalValue"]), reverse=True)
    return out


def build_by_stock(gurus: list[dict], max_holders: int = 60) -> list[dict]:
    """종목 검색·상세용: 종목별 보유 구루 목록과 컨센서스 카운트."""
    book: dict[str, dict] = {}
    for g in gurus:
        for h in g.get("holdings", []):
            if h.get("option"):
                continue
            key = h["cusip"]
            e = book.setdefault(key, dict(cusip=key, issuer=h["issuer"], ticker=h.get("ticker"),
                                          titleOfClass=h["titleOfClass"], holders=[],
                                          totalValue=0, buyers=0, sellers=0, newBuyers=0))
            e["holders"].append(dict(guruId=g["id"], nameKo=g["nameKo"], fundShort=g["fundShort"],
                                     weight=h["weight"], change=h["change"], value=h["value"],
                                     sharesDelta=h.get("sharesDelta"), reportDate=g["reportDate"],
                                     estAvg=h.get("estAvg"), premiumPct=h.get("premiumPct")))
            e["totalValue"] += h["value"]
            if h["change"] == "new":
                e["buyers"] += 1
                e["newBuyers"] += 1
            elif h["change"] == "increase":
                e["buyers"] += 1
            elif h["change"] == "decrease":
                e["sellers"] += 1
        for s in g.get("soldOut", []):
            e = book.get(s["cusip"])
            if e and not s.get("option"):
                e["sellers"] += 1
    out = []
    for e in book.values():
        e["holders"].sort(key=lambda x: x["value"], reverse=True)
        e["holderCount"] = len(e["holders"])
        e["holders"] = e["holders"][:max_holders]
        e["totalValueLabel"] = _fmt_usd(e["totalValue"])
        out.append(e)
    out.sort(key=lambda e: e["totalValue"], reverse=True)
    return out


def build_overlap(stocks: list[dict], limit: int = 60) -> list[dict]:
    """구루 컨센서스(Overlap): 여러 구루가 함께 보유한 종목 랭킹."""
    ranked = sorted(stocks, key=lambda e: (e["holderCount"], e.get("newBuyers", 0),
                                            e["buyers"], e["totalValue"]), reverse=True)
    out = []
    for e in ranked[:limit]:
        out.append(dict(cusip=e["cusip"], issuer=e["issuer"], ticker=e.get("ticker"),
                        titleOfClass=e["titleOfClass"], holderCount=e["holderCount"],
                        buyerCount=e["buyers"], newBuyerCount=e.get("newBuyers", 0),
                        sellerCount=e["sellers"], totalValue=e["totalValue"],
                        totalValueLabel=e["totalValueLabel"], holders=e["holders"][:16]))
    return out


# ---------------------------------------------------------------------------
# 13D/13G 본문 파싱 → FRESH 13D
# ---------------------------------------------------------------------------
def _strip_markup(s: str) -> str:
    s = re.sub(r"<[^>]+>", " ", s)
    s = html.unescape(s)
    return re.sub(r"\s+", " ", s).strip()


def _first_tag(raw: str, *tags: str):
    for t in tags:
        m = re.search(rf"<(?:\w+:)?{t}\b[^>]*>([\s\S]*?)</(?:\w+:)?{t}>", raw, re.I)
        if m:
            v = _strip_markup(m.group(1))
            if v:
                return v
    return None


def _all_tags(raw: str, *tags: str) -> list[str]:
    out: list[str] = []
    for t in tags:
        for m in re.finditer(rf"<(?:\w+:)?{t}\b[^>]*>([\s\S]*?)</(?:\w+:)?{t}>", raw, re.I):
            v = _strip_markup(m.group(1))
            if v:
                out.append(v)
    return out


def _num_list(vals: list[str]) -> list[float]:
    out = []
    for v in vals:
        m = re.search(r"-?\d[\d,]*(?:\.\d+)?", v.replace(",", ""))
        if m:
            try:
                out.append(float(m.group(0)))
            except ValueError:
                pass
    return out


def _parse_us_date(v: str | None) -> str | None:
    if not v:
        return None
    v = v.strip()
    m = re.match(r"(\d{1,2})/(\d{1,2})/(\d{4})", v)
    if m:
        return f"{int(m.group(3)):04d}-{int(m.group(1)):02d}-{int(m.group(2)):02d}"
    m = re.match(r"(\d{4})-(\d{2})-(\d{2})", v)
    if m:
        return v[:10]
    return None


def _purpose_ko(form: str, purpose: str | None) -> str:
    """13D/13G 본문에서 취득·변동 사유를 짧은 한국어 라벨로 분류."""
    if "13G" in form:
        return "패시브 지분"
    p = (purpose or "").lower()
    if any(k in p for k in ("board", "director", "nominee")):
        return "이사회 개입"
    if any(k in p for k in ("merger", "acquisition", "sale of", "strategic alternatives", "tender offer", "sale transaction")):
        return "매각·합병 추진"
    if any(k in p for k in ("delist", "deregister")):
        return "상장폐지 추진"
    if any(k in p for k in ("undervalued", "shareholder value", "capital allocation", "dividend", "repurchase", "buyback")):
        return "주주가치 제고"
    if "13D" in form:
        return "행동주의 투자"
    return "지분 변동"


def parse_13d_body(raw: str, form: str) -> dict:
    """SCHEDULE 13D/13G 원문(XML 또는 HTML)에서 대상·지분율·사유를 파싱한다."""
    issuer = _first_tag(raw, "issuerName", "nameOfIssuer")
    cusip = _first_tag(raw, "issuerCusipNumber", "issuerCusip", "cusip")
    if cusip:
        cusip = cusip.upper().replace("-", "")[:9]
    issuer_cik = _first_tag(raw, "issuerCIK", "issuerCik", "issuerCikNumber")
    if issuer_cik:
        m = re.search(r"\d{1,10}", issuer_cik)
        issuer_cik = m.group(0).zfill(10) if m else None
    event_date = _parse_us_date(
        _first_tag(raw, "eventDateRequiresFilingThisStatement", "dateOfEvent", "eventDate")
    )
    pcts = _num_list(_all_tags(raw, "percentOfClass", "classPercent", "percentOfClassSecurities"))
    pcts = [p for p in pcts if 0 < p <= 100]
    percent = round(max(pcts), 2) if pcts else None
    shares_vals = _num_list(_all_tags(raw, "aggregateAmountOwned", "reportingPersonBeneficiallyOwnedAggregateNumberOfShares"))
    shares = max(shares_vals) if shares_vals else None

    purpose_raw = None
    m = re.search(r"<(?:\w+:)?transactionPurpose\b[^>]*>([\s\S]*?)</(?:\w+:)?transactionPurpose>", raw, re.I)
    if m:
        purpose_raw = _strip_markup(m.group(1))
    if not purpose_raw:
        m = re.search(r"<(?:\w+:)?item4\b[^>]*>([\s\S]*?)</(?:\w+:)?item4>", raw, re.I)
        if m:
            purpose_raw = _strip_markup(m.group(1))
    if not purpose_raw or form.startswith("SC 13G") or "13G" in form:
        rule = _first_tag(raw, "designateRulePursuantThisScheduleFiled", "designateRule")
        comments = _first_tag(raw, "comments", "commentText")
        purpose_raw = purpose_raw or comments
        rule_out = rule
    else:
        rule_out = _first_tag(raw, "designateRulePursuantThisScheduleFiled")
    purpose = None
    if purpose_raw:
        purpose = re.sub(r"\s+", " ", purpose_raw).strip()
        if len(purpose) > 260:
            purpose = purpose[:257].rstrip() + "…"
    return dict(issuer=issuer, cusip=cusip or None, issuerCik=issuer_cik, eventDate=event_date,
                percent=percent, shares=int(shares) if shares else None,
                purpose=purpose, rule=rule_out)


_SEC_TICKER_MAP: dict[int, str] | None = None


def sec_company_tickers() -> dict[int, str]:
    """SEC company_tickers.json: issuer CIK → 상장 티커."""
    global _SEC_TICKER_MAP
    if _SEC_TICKER_MAP is not None:
        return _SEC_TICKER_MAP
    try:
        d = sec_json("https://www.sec.gov/files/company_tickers.json", max_age=7 * 24 * 3600)
        _SEC_TICKER_MAP = {int(v["cik_str"]): str(v["ticker"]).upper().replace(".", "-") for v in d.values()}
    except Exception as e:  # noqa: BLE001
        WARNINGS.append(f"SEC company_tickers.json 조회 실패: {e}")
        _SEC_TICKER_MAP = {}
    return _SEC_TICKER_MAP


def build_fresh13d(gurus: list[dict]) -> list[dict]:
    """각 구루 CIK 의 최근 SC 13D/13G(SCHEDULE 포함) 공시를 찾아 본문까지 파싱한다."""
    today = datetime.now(timezone.utc).date()
    cutoff_13d = (today - timedelta(days=FRESH13D_13D_DAYS)).isoformat()
    cutoff_13g = (today - timedelta(days=FRESH13D_DAYS)).isoformat()
    cands_13d: list[dict] = []
    cands_13g: list[dict] = []
    for g in gurus:
        if not g.get("cik"):
            continue
        try:
            d = sec_json(f"https://data.sec.gov/submissions/CIK{g['cik']}.json")
        except RuntimeError:
            continue
        f = d["filings"]["recent"]
        got_d = got_g = 0
        for i, form in enumerate(f["form"]):
            raw_form = str(form)
            norm = raw_form.replace("SCHEDULE ", "SC ").strip()
            m = re.match(r"^SC 13([DG])(/A)?$", norm)
            if not m:
                continue
            date = f["filingDate"][i]
            row = dict(guruId=g["id"], nameKo=g["nameKo"], fundShort=g["fundShort"],
                       rawForm=raw_form, form=norm, baseForm=f"13{m.group(1)}",
                       filedDate=date, accession=f["accessionNumber"][i],
                       doc=str(f["primaryDocument"][i]), cik=g["cik"])
            if m.group(1) == "D":
                if date >= cutoff_13d and got_d < FRESH13D_13D_PER_GURU:
                    cands_13d.append(row)
                    got_d += 1
            else:
                if date >= cutoff_13g and got_g < FRESH13D_PER_GURU:
                    cands_13g.append(row)
                    got_g += 1

    # 13D(행동주의)를 먼저 채우고 남는 자리를 최신 13G 로 채운다.
    picked: list[dict] = []
    per: dict[str, int] = {}
    for c in sorted(cands_13d, key=lambda c: (c["filedDate"], c["accession"]), reverse=True):
        if per.get(c["guruId"], 0) >= FRESH13D_13D_PER_GURU:
            continue
        picked.append(c)
        per[c["guruId"]] = per.get(c["guruId"], 0) + 1
        if len(picked) >= FRESH13D_13D_LIMIT:
            break
    per_g: dict[str, int] = {}
    for c in sorted(cands_13g, key=lambda c: (c["filedDate"], c["accession"]), reverse=True):
        if len(picked) >= FRESH13D_LIMIT:
            break
        if per_g.get(c["guruId"], 0) >= FRESH13D_PER_GURU:
            continue
        picked.append(c)
        per_g[c["guruId"]] = per_g.get(c["guruId"], 0) + 1
    picked.sort(key=lambda c: (c["filedDate"], c["accession"]), reverse=True)

    tickers = sec_company_tickers()
    out: list[dict] = []
    seen: set[tuple] = set()
    for c in picked:
        acc = c["accession"]
        cik_int = str(int(c["cik"]))
        base = c["doc"].split("/")[-1]
        url = f"https://www.sec.gov/Archives/edgar/data/{cik_int}/{acc.replace('-', '')}/{base}"
        try:
            raw = _fetch(url)
        except RuntimeError:
            continue
        info = parse_13d_body(raw, c["form"])
        if not info.get("issuer") and not info.get("cusip"):
            continue
        below5 = re.search(r"<(?:(?:\w+:)?)classOwnership5PercentOrLess[^>]*>\s*Y", raw, re.I) is not None
        key = (c["guruId"], (info.get("issuer") or "").lower(), c["baseForm"])
        if key in seen:
            continue
        seen.add(key)
        ticker = tickers.get(int(info["issuerCik"])) if info.get("issuerCik") else None
        row = dict(
            id=f"{c['guruId']}-{acc}",
            guruId=c["guruId"], nameKo=c["nameKo"], fundShort=c["fundShort"],
            form=c["form"], rawForm=c["rawForm"], filedDate=c["filedDate"],
            eventDate=info.get("eventDate"), accession=acc,
            issuer=info.get("issuer"), issuerCik=info.get("issuerCik"),
            ticker=ticker, cusip=info.get("cusip"),
            percent=info.get("percent"), shares=info.get("shares"), below5=below5,
            purpose=info.get("purpose"), rule=info.get("rule"),
            purposeKo=_purpose_ko(c["form"], info.get("purpose") or info.get("rule")),
            stance="activist" if c["baseForm"] == "13D" else "passive",
            url=url,
        )
        out.append(row)
    out.sort(key=lambda r: (r["filedDate"], r["accession"]), reverse=True)
    return out


# ---------------------------------------------------------------------------
def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=DEFAULT_OUT)
    ap.add_argument("--no-prices", action="store_true", help="가격/티커 조회 없이 13F만 수집")
    ap.add_argument("--only", default="", help="쉼표로 구분한 구루 id 만 수집(점검용: buffett,wood)")
    args = ap.parse_args()
    only = {x.strip() for x in args.only.split(",") if x.strip()}
    guru_list = [g for g in GURUS if not only or g["id"] in only]

    started = time.time()
    print(f"SEC EDGAR 13F 수집 시작 · UA {USER_AGENT_SOURCE}", flush=True)
    gurus = []
    for g in guru_list:
        print(f"  · {g['ko']} ({g['fund']})", flush=True)
        guru = build_guru(g)
        if guru.get("no13f"):
            print(f"      → 13F 없음: {guru.get('dataNote')}", flush=True)
        else:
            print(f"      → {guru['reportDate']} 기준 {guru['positionCount']}종목 "
                  f"{guru['totalValueLabel']} · {len(guru.get('quarters', []))}분기 추이", flush=True)
        gurus.append(guru)

    with_data = [g for g in gurus if g.get("holdings")]
    if len(with_data) < 10 and not only:
        print(f"!! 13F 데이터를 가진 구루가 {len(with_data)}명뿐입니다. 최소 10명이 필요합니다.", file=sys.stderr)
        print(f"!! User-Agent 출처: {USER_AGENT_SOURCE} · 연락처 포함: {'@' in USER_AGENT}", file=sys.stderr)
        for w in WARNINGS[:5]:
            print(f"!! {w}", file=sys.stderr)
        return 2

    if not args.no_prices:
        print("CUSIP→티커 매핑", flush=True)
        mapping = add_tickers(gurus)
        print(f"  · 티커 매핑 {len(mapping)}개", flush=True)
        tickers = sorted(set(mapping.values()))
        # 1년 전 비교 시점이 2년 범위 밖이면(오래된 공시 구루) 5년 시세를 받는다.
        earliest = "9999-99-99"
        for g in gurus:
            if g.get("reportDate"):
                earliest = min(earliest, _shift_months(g["reportDate"], -12))
        today = datetime.now(timezone.utc).date().isoformat()
        span = "2y" if earliest >= _shift_months(today, -23) else "5y"
        print(f"시세 조회 {len(tickers)}종목 (range={span})", flush=True)
        spark = yahoo_spark(tickers, span)
        apply_market_data(gurus, spark)

        # 상위 종목(티커 매핑 분)만 보관 목록을 자른다.
        for g in gurus:
            full = len(g.get("holdings", []))
            g["holdings"] = g.get("holdings", [])[:30]
            g["holdingsShown"] = len(g["holdings"])
            g["holdingsTotal"] = full
            g["soldOut"] = g.get("soldOut", [])[:8]
    else:
        for g in gurus:
            g.pop("_qhist", None)
            full = len(g.get("holdings", []))
            g["holdings"] = g.get("holdings", [])[:30]
            g["holdingsShown"] = len(g["holdings"])
            g["holdingsTotal"] = full
            g["soldOut"] = g.get("soldOut", [])[:8]

    print("파생 데이터 계산", flush=True)
    consensus = build_consensus(gurus)
    by_stock = build_by_stock(gurus)
    overlap = build_overlap(by_stock)
    print("13D/13G 본문 파싱", flush=True)
    fresh13d = build_fresh13d(gurus)

    consensus = [c for c in consensus if c["buyerCount"] >= 2][:150]
    # 검색·종목 화면용: 금액 상위 700개 + 보유 구루가 많은 종목이 잘리지 않게 상위 60개를 합친다.
    top_by_value = by_stock[:700]
    have = {s["cusip"] for s in top_by_value}
    extra = [s for s in sorted(by_stock, key=lambda e: e["holderCount"], reverse=True)[:60]
             if s["cusip"] not in have]
    by_stock_out = top_by_value + extra

    # 랭킹: 공개 CAGR 있는 구루 → CAGR 내림차순, 없는 구루 → 13F 1년 수익률 내림차순
    ranked = sorted([g for g in gurus if g["cagr"] is not None], key=lambda g: g["cagr"], reverse=True)
    rest = [g for g in gurus if g["cagr"] is None]
    rest.sort(key=lambda g: ((g.get("return13f") or {}).get("oneYear") or -999), reverse=True)
    ranked += rest
    for i, g in enumerate(ranked, 1):
        g["rank"] = i

    latest = max((g["reportDate"] for g in gurus if g.get("reportDate")), default=None)
    # 전체 구루가 공통으로 쓰는 분기 목록(오래된 분기 → 최신 분기), 종목별 비중 추이 합산에 쓴다.
    qset = sorted({d for g in gurus for d in g.get("quarters", [])})[-HISTORY_QUARTERS:]
    payload = dict(
        generatedAt=datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds"),
        source="SEC EDGAR 13F-HR · 13D/13G 공시 (data.sec.gov)",
        latestReportDate=latest,
        guruCount=len(gurus),
        gurusWithData=len(with_data),
        quarterDates=qset,
        estAvgBasis="최근 6분기 13F 분기말 보고 가액÷주식수로 추정한 예상 평균 매입단가(분할 보정)",
        gurus=ranked,
        consensus=consensus,
        overlap=overlap,
        fresh13d=fresh13d,
        warnings=WARNINGS,
    )
    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=1)
    size = os.path.getsize(args.out)
    print(f"저장: {args.out} ({size/1024:.0f} KB, {time.time()-started:.0f}s)", flush=True)
    print(f"구루 {len(gurus)}명 / 13F 보유 {len(with_data)}명 / 컨센서스 {len(consensus)}종목 / "
          f"오버랩 {len(overlap)}종목 / FRESH 13D {len(fresh13d)}건", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())

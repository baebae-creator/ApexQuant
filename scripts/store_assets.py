"""ApexQuant Play 스토어 등록정보 에셋 — 아이콘 512, 피처 그래픽 1024x500 (EN/KO), 휴대전화 스크린샷 1080x1920 (EN/KO)."""
import os

from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = "/workspace/store-assets/apexquant"
BG = (11, 14, 20)          # #0B0E14
WHITE = (255, 255, 255)
GRAY = (150, 160, 175)
GREEN = (34, 197, 94)      # #22C55E
OXANIUM = os.path.join(ROOT, "assets/fonts/Oxanium-ExtraBold.ttf")
PRETEND_B = "/workspace/fonts/Pretendard-Bold.otf"
PRETEND_SB = "/workspace/fonts/Pretendard-SemiBold.otf"


def ensure_out():
    os.makedirs(f"{OUT}/screenshots_en", exist_ok=True)
    os.makedirs(f"{OUT}/screenshots_ko", exist_ok=True)


def icon():
    im = Image.open(os.path.join(ROOT, "assets/icon.png")).convert("RGBA")
    bg = Image.new("RGB", im.size, BG)
    bg.paste(im, (0, 0), im)
    bg.resize((512, 512), Image.LANCZOS).save(f"{OUT}/icon_512.png", optimize=True)


FEATURES = {
    "en": {
        "word": "APEXQUANT",
        "line1": "Your rules,",
        "line2": "your quant engine",
        "sub": "5x Long · crash bounce · BTC cycle · sector RS",
    },
    "ko": {
        "word": "APEXQUANT",
        "line1": "내 규칙으로 돌리는",
        "line2": "퀀트 · 모의투자",
        "sub": "5x Long · 급락 반등 · BTC 4주기 · 섹터 RS",
    },
}


def feature(lang):
    cfg = FEATURES[lang]
    W, H = 1024, 500
    canvas = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(canvas)

    # 은은한 그린 글로우 (오른쪽 아래)
    glow = Image.new("RGB", (W, H), BG)
    gd = ImageDraw.Draw(glow)
    for r in range(420, 0, -6):
        a = int(30 * (1 - r / 420))
        gd.ellipse([W - 250 - r, H - 110 - r, W - 250 + r, H - 110 + r], fill=(a // 4, a, a * 3 // 5))
    from PIL import ImageFilter
    glow = glow.filter(ImageFilter.GaussianBlur(90))
    canvas = Image.blend(canvas, glow, 0.75)
    d = ImageDraw.Draw(canvas)

    ic = Image.open(f"{OUT}/icon_512.png").convert("RGB").resize((288, 288), Image.LANCZOS)
    canvas.paste(ic, (84, 106))
    d.rounded_rectangle([84, 106, 372, 394], radius=64, outline=(38, 46, 58), width=3)

    sub_size = 30 if lang == "ko" else 26
    f_sub = ImageFont.truetype(PRETEND_SB, sub_size)
    while sub_size > 16:
        f_sub = ImageFont.truetype(PRETEND_SB, sub_size)
        if d.textlength(cfg["sub"], font=f_sub) <= 540:
            break
        sub_size -= 2
    f_kr = ImageFont.truetype(PRETEND_B, 46)
    size = 92
    while size > 40:
        f_word = ImageFont.truetype(OXANIUM, size)
        if d.textlength(cfg["word"], font=f_word) <= 560:
            break
        size -= 2
    d.text((432, 118), cfg["word"], font=f_word, fill=WHITE)
    d.rounded_rectangle([438, 226, 502, 234], radius=4, fill=GREEN)
    d.text((432, 262), cfg["line1"], font=f_kr, fill=WHITE)
    d.text((432, 316), cfg["line2"], font=f_kr, fill=WHITE)
    d.text((432, 392), cfg["sub"], font=f_sub, fill=GRAY)
    canvas.save(f"{OUT}/feature_graphic_1024x500_{lang}.png", optimize=True)


CAPS = {
    "en": [
        ("apk3/412x915_01_home_briefing", "The market,\nin one line", "S&P vs 200-day · VIX · leading sector · BTC cycle"),
        ("apk3/412x915_02_home_allocation", "Allocation against\nthe target", "Stock · gold · cash/MMF with drift in points"),
        ("apk3/412x915_03_home_heatmap", "12 sectors,\none glance", "Day change by colour · RS rank · tap for leaders"),
        ("apk3/412x915_06_engine_criteria", "Four strict lines\nbefore any entry", "Liquidity · trend · cashflow · BTC gate"),
        ("apk3/412x915_07_engine_sectors", "Sector rotation\nin real time", "1m/3m/6m blended relative strength"),
        ("apk3/412x915_04_heatmap_sheet", "Drill into\nany theme", "Constituents with 3M RS and live price"),
    ],
    "ko": [
        ("apk3/412x915_08_home_ko_briefing", "시장을\n한 줄로", "S&P·VIX·주도 섹터를 규칙 엔진이 읽습니다"),
        ("apk3/412x915_09_home_ko_allocation", "목표 대비\n자산 배분", "주식 · 금 · 현금/MMF, 드리프트 pt"),
        ("apk3/412x915_10_home_ko_heatmap", "12개 섹터,\n한눈에", "색은 당일 등락 · RS 순위 · 탭하면 구성 종목"),
        ("apk3/412x915_13_engine_ko_criteria", "네 줄을 통과한\n종목만", "유동성 · 추세 · 현금흐름 · BTC 게이트"),
        ("apk3/412x915_12_engine_ko_portfolios", "전략 포트폴리오\n선택", "기본 · 공격 · 방어 프리셋"),
        ("apk3/412x915_11_heatmap_sheet_ko", "테마를\n파고들기", "구성 종목 · 3개월 RS · 실시간 가격"),
    ],
}


def screenshots(lang):
    W, H = 1080, 1920
    f_title = ImageFont.truetype(PRETEND_B, 72)
    f_sub = ImageFont.truetype(PRETEND_SB, 38)
    for i, (name, title, sub) in enumerate(CAPS[lang], start=1):
        src = Image.open(os.path.join(ROOT, "shots", f"{name}.png")).convert("RGB")
        canvas = Image.new("RGB", (W, H), BG)
        d = ImageDraw.Draw(canvas)

        lines = title.split("\n")
        top_of_card = 104 + 90 * len(lines) + 6 + 52 + 84
        avail_h = H - top_of_card - 40
        scale = min(avail_h / src.height, (W - 150) / src.width)
        nw, nh = int(src.width * scale), int(src.height * scale)
        im = src.resize((nw, nh), Image.LANCZOS)
        px, py = (W - nw) // 2, top_of_card + (avail_h - nh) // 2

        d.rounded_rectangle([px - 14, py - 14, px + nw + 14, py + nh + 14], radius=44, fill=(20, 25, 34))

        y = 104
        for line in lines:
            d.text((W // 2, y), line, font=f_title, fill=WHITE, anchor="ma")
            y += 90
        y += 6
        d.text((W // 2, y), sub, font=f_sub, fill=GRAY, anchor="ma")

        canvas.paste(im, (px, py), None)
        flat = name.replace("apk3/", "").replace("/", "_")
        out = f"{OUT}/screenshots_{lang}/{i:02d}_{flat}.png"
        canvas.save(out, optimize=True)
        print(out, canvas.size)


if __name__ == "__main__":
    ensure_out()
    icon()
    feature("en")
    feature("ko")
    screenshots("en")
    screenshots("ko")
    for f in ["icon_512.png", "feature_graphic_1024x500_en.png", "feature_graphic_1024x500_ko.png"]:
        print(f, Image.open(f"{OUT}/{f}").size)

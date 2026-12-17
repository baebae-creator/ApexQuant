/**
 * ApexQuant 디자인 토큰 — 구루픽·볼트가드와 같은 다크 핀테크 톤.
 *
 * #0B0E14 바탕 위 #131822 카드, 얇은 보더.
 * 상태색은 그린(수익·진입) · 레드(손실·청산) · 앰버(대기·경고) · 스카이(정보) 네 가지.
 * 숫자·워드마크는 Oxanium, 본문은 시스템 산세리프.
 */
export const C = {
  bg: '#0B0E14',
  bgDeep: '#07090E',
  surface: '#131822',
  surfaceAlt: '#1A2030',
  surfaceHi: '#232B3D',
  border: 'rgba(255,255,255,0.08)',
  borderStrong: 'rgba(255,255,255,0.16)',

  text: '#F5F7FA',
  textSub: '#8B93A7',
  textFaint: '#5C6478',

  green: '#22C55E',
  greenBright: '#4ADE80',
  greenBg: 'rgba(34,197,94,0.14)',
  greenLine: 'rgba(34,197,94,0.45)',
  red: '#EF4444',
  redBright: '#F87171',
  redBg: 'rgba(239,68,68,0.13)',
  amber: '#F59E0B',
  amberBright: '#FBBF24',
  amberBg: 'rgba(245,158,11,0.14)',
  blue: '#38BDF8',
  blueBright: '#7DD3FC',
  blueBg: 'rgba(56,189,248,0.14)',
  purple: '#A78BFA',
  purpleBg: 'rgba(167,139,250,0.14)',
  gold: '#F5C451',
  goldBg: 'rgba(245,196,81,0.14)',
  slate: '#64748B',

  white: '#FFFFFF',
  scrim: 'rgba(3,5,9,0.8)',
  navBg: 'rgba(11,14,20,0.97)',
} as const;

export const S = {
  screenX: 18,
  radius: 18,
  radiusSm: 12,
  pill: 999,
  rule: 1,
  tabbarH: 58,
} as const;

export const FONT = {
  tech: 'Oxanium_800ExtraBold',
  techSemi: 'Oxanium_600SemiBold',
} as const;

export const T = {
  display: { fontSize: 28, lineHeight: 34, letterSpacing: -0.8, fontWeight: '700' as const, color: C.text },
  h1: { fontSize: 22, lineHeight: 28, letterSpacing: -0.4, fontWeight: '700' as const, color: C.text },
  h2: { fontSize: 17, lineHeight: 23, letterSpacing: -0.2, fontWeight: '700' as const, color: C.text },
  h3: { fontSize: 15, lineHeight: 20, letterSpacing: -0.1, fontWeight: '600' as const, color: C.text },
  numLg: {
    fontSize: 36,
    lineHeight: 42,
    letterSpacing: -0.8,
    fontWeight: '700' as const,
    color: C.text,
    fontFamily: FONT.tech,
  },
  num: {
    fontSize: 21,
    lineHeight: 26,
    letterSpacing: -0.2,
    fontWeight: '700' as const,
    color: C.text,
    fontFamily: FONT.tech,
  },
  numSm: {
    fontSize: 16,
    lineHeight: 21,
    fontWeight: '700' as const,
    color: C.text,
    fontFamily: FONT.techSemi,
  },
  body: { fontSize: 14, lineHeight: 21, color: C.text },
  bodySm: { fontSize: 13, lineHeight: 19, color: C.textSub },
  meta: { fontSize: 12, lineHeight: 17, color: C.textSub },
  micro: { fontSize: 10.5, lineHeight: 14, letterSpacing: 1.2, fontWeight: '600' as const, color: C.textSub },
  tag: { fontSize: 11, lineHeight: 15, fontWeight: '600' as const, color: C.textSub },
  mono: {
    fontSize: 12,
    lineHeight: 17,
    fontFamily: 'monospace' as const,
    color: C.textSub,
    letterSpacing: -0.1,
  },
} as const;

/** 트랙별 색·약자. 배지·차트·범례가 같은 색을 쓴다. */
export const TRACK_COLORS: Record<string, string> = {
  LONG_400X: C.green,
  CRASH_BOUNCE: C.blue,
  PANDEMIC_VACCINE: C.purple,
  CASH_GOLD: C.gold,
  DEFENSE_PARKING: C.gold,
  FOREVER_TECH: C.greenBright,
  TF_CLONE: C.blue,
  TF_DIP: C.amberBright,
  GURU_CLONE: C.blueBright,
  GURU_DEFENSE: C.gold,
};

export const TRACK_LABEL_KEY: Record<string, string> = {
  LONG_400X: 'track.long',
  CRASH_BOUNCE: 'track.bounce',
  PANDEMIC_VACCINE: 'track.vaccine',
  DEFENSE_PARKING: 'track.parking',
  FOREVER_TECH: 'track.foreverTech',
  TF_CLONE: 'track.tfClone',
  TF_DIP: 'track.tfDip',
  GURU_CLONE: 'track.guruClone',
  GURU_DEFENSE: 'track.guruDefense',
};

export const REGIME_COLOR: Record<string, { fg: string; bg: string; line: string }> = {
  OVERHEAT: { fg: C.amberBright, bg: C.amberBg, line: 'rgba(245,158,11,0.45)' },
  NORMAL: { fg: C.greenBright, bg: C.greenBg, line: C.greenLine },
  PANIC: { fg: C.redBright, bg: C.redBg, line: 'rgba(239,68,68,0.45)' },
};

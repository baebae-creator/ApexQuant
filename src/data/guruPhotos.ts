import type { ImageSourcePropType } from 'react-native';

/**
 * 구루·내부자 실사 얼굴 사진 — 256×256 정사각 크롭, 로컬 에셋이라 네트워크 없이 항상 뜬다.
 *
 * · 구루픽(gurufollow)이 확보한 39명분을 그대로 가져왔다(`gurufollow/app/assets/gurus`).
 * · 없는 인물은 Wikimedia Commons 공개 사진을 받아 256×256 으로 맞췄다(하워드 막스·클리프 애스니스·
 *   캐시 우드·제이미 다이먼·래리 핑크·밥 아이거 등).
 * · 사진이 없는 펀드·기관(예: AQR·D.E. Shaw·하버드)은 `GuruAvatar` 가 이름 머리글자 원형으로 폴백한다.
 *
 * 왜 함수로 감쌌나: Metro 는 require('...jpg') 를 번들 시점에 정적 자산 id 로 바꾸지만,
 * Node(단위 테스트)에는 그 해석기가 없다. 그래서 로더를 지연 호출하고 실패하면 undefined 로
 * 떨어뜨린다 — 테스트는 `GURU_PHOTO_IDS` 와 파일 존재로 검증한다.
 */
const LOADERS: Record<string, () => ImageSourcePropType> = {

  ackman: () => require('../../assets/gurus/ackman.jpg'),
  alphabet: () => require('../../assets/gurus/alphabet.jpg'),
  amon: () => require('../../assets/gurus/amon.jpg'),
  ark: () => require('../../assets/gurus/ark.jpg'),
  asness: () => require('../../assets/gurus/asness.jpg'),
  baron: () => require('../../assets/gurus/baron.jpg'),
  barra: () => require('../../assets/gurus/barra.jpg'),
  benioff: () => require('../../assets/gurus/benioff.jpg'),
  bezos: () => require('../../assets/gurus/bezos.jpg'),
  bourla: () => require('../../assets/gurus/bourla.jpg'),
  buffett: () => require('../../assets/gurus/buffett.jpg'),
  catz: () => require('../../assets/gurus/catz.jpg'),
  chesky: () => require('../../assets/gurus/chesky.jpg'),
  cohen: () => require('../../assets/gurus/cohen.jpg'),
  coleman: () => require('../../assets/gurus/coleman.jpg'),
  cook: () => require('../../assets/gurus/cook.jpg'),
  dalio: () => require('../../assets/gurus/dalio.jpg'),
  dell: () => require('../../assets/gurus/dell.jpg'),
  dimon: () => require('../../assets/gurus/dimon.jpg'),
  dorsey: () => require('../../assets/gurus/dorsey.jpg'),
  druckenmiller: () => require('../../assets/gurus/druckenmiller.jpg'),
  ellison: () => require('../../assets/gurus/ellison.jpg'),
  englander: () => require('../../assets/gurus/englander.jpg'),
  fink: () => require('../../assets/gurus/fink.jpg'),
  gates: () => require('../../assets/gurus/gates.jpg'),
  griffin: () => require('../../assets/gurus/griffin.jpg'),
  halvorsen: () => require('../../assets/gurus/halvorsen.jpg'),
  hastings: () => require('../../assets/gurus/hastings.jpg'),
  hocktan: () => require('../../assets/gurus/hocktan.jpg'),
  hohn: () => require('../../assets/gurus/hohn.jpg'),
  icahn: () => require('../../assets/gurus/icahn.jpg'),
  iger: () => require('../../assets/gurus/iger.jpg'),
  jassy: () => require('../../assets/gurus/jassy.jpg'),
  jensen: () => require('../../assets/gurus/jensen.jpg'),
  karp: () => require('../../assets/gurus/karp.jpg'),
  khosrowshahi: () => require('../../assets/gurus/khosrowshahi.jpg'),
  klarman: () => require('../../assets/gurus/klarman.jpg'),
  laffont: () => require('../../assets/gurus/laffont.jpg'),
  lilu: () => require('../../assets/gurus/lilu.jpg'),
  loeb: () => require('../../assets/gurus/loeb.jpg'),
  mandel: () => require('../../assets/gurus/mandel.jpg'),
  marks: () => require('../../assets/gurus/marks.jpg'),
  musk: () => require('../../assets/gurus/musk.jpg'),
  nadella: () => require('../../assets/gurus/nadella.jpg'),
  nbim: () => require('../../assets/gurus/nbim.jpg'),
  niccol: () => require('../../assets/gurus/niccol.jpg'),
  nps: () => require('../../assets/gurus/nps.jpg'),
  nvidia: () => require('../../assets/gurus/nvidia.jpg'),
  oaktree: () => require('../../assets/gurus/oaktree.jpg'),
  pichai: () => require('../../assets/gurus/pichai.jpg'),
  pif: () => require('../../assets/gurus/pif.jpg'),
  robertson: () => require('../../assets/gurus/robertson.jpg'),
  saylor: () => require('../../assets/gurus/saylor.jpg'),
  siebel: () => require('../../assets/gurus/siebel.jpg'),
  simons: () => require('../../assets/gurus/simons.jpg'),
  son: () => require('../../assets/gurus/son.jpg'),
  soros: () => require('../../assets/gurus/soros.jpg'),
  spiegel: () => require('../../assets/gurus/spiegel.jpg'),
  su: () => require('../../assets/gurus/su.jpg'),
  tepper: () => require('../../assets/gurus/tepper.jpg'),
  thiel: () => require('../../assets/gurus/thiel.jpg'),
  tudor: () => require('../../assets/gurus/tudor.jpg'),
  wood: () => require('../../assets/gurus/wood.jpg'),
  zuckerberg: () => require('../../assets/gurus/zuckerberg.jpg'),
};

export const GURU_PHOTO_IDS = Object.keys(LOADERS);

/** 구루 id → 사진. 없거나 이 환경이 자산을 못 읽으면 undefined(아바타가 이니셜로 폴백). */
/**
 * 구루픽 데이터는 펀드 id 를 쓰지만 사진 파일은 인물 이름으로 저장돼 있다
 * (AQR=클리프 애스니스, 오크트리=하워드 막스, ARK=캐시 우드, Scion=마이클 버리).
 */
const PHOTO_ALIAS: Record<string, string> = {
  aqr: 'asness',
  oaktree: 'marks',
  ark: 'wood',
  scion: 'burry',
};

export function guruPhoto(id?: string | null): ImageSourcePropType | undefined {
  if (!id) return undefined;
  const loader = LOADERS[id] ?? LOADERS[PHOTO_ALIAS[id] ?? ''];
  if (!loader) return undefined;
  try {
    return loader();
  } catch {
    return undefined;
  }
}

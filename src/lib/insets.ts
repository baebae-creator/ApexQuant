/**
 * 화면 안전여백 — 상태바·컷아웃(위), 내비게이션 바(아래).
 *
 * react-native-safe-area-context 값을 우선 쓰고, 엣지투엣지(Android 15+)에서
 * 0 으로 보고되는 기기를 위해 StatusBar.currentHeight 로 보강한다.
 * 웹은 브라우저 인셋을 그대로 쓴다.
 */
import { useEffect, useState } from 'react';
import { Platform, StatusBar as RNStatusBar } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const MIN_TOP = 12;
const MIN_BOTTOM = 10;

/** 상태바 높이(dp). 측정값이 없을 때만 쓴다. */
function statusBarHeight(): number {
  const fromRn = typeof RNStatusBar.currentHeight === 'number' ? RNStatusBar.currentHeight : 0;
  return Math.max(fromRn, 24);
}

export function useSafeInsets(): { top: number; bottom: number } {
  const insets = useSafeAreaInsets();
  const [androidTop, setAndroidTop] = useState(0);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    // 첫 프레임에는 0 이 올 수 있어 잠시 뒤 다시 읽는다.
    const read = () => setAndroidTop(statusBarHeight());
    read();
    const timer = setTimeout(read, 600);
    return () => clearTimeout(timer);
  }, []);

  if (Platform.OS === 'android') {
    const top = Math.max(insets.top, androidTop || 0);
    return { top, bottom: insets.bottom };
  }
  return { top: insets.top, bottom: insets.bottom };
}

export const padTopOf = (top: number) => Math.max(top, MIN_TOP);
export const padBottomOf = (bottom: number) => Math.max(bottom, MIN_BOTTOM);

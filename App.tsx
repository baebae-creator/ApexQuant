import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import React, { useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as NavigationBar from 'expo-navigation-bar';
import { C, S } from './src/theme';
import { StoreProvider, useStore, type Tab } from './src/store';
import { useSafeInsets, padBottomOf } from './src/lib/insets';
import { useI18n } from './src/i18n';
import { Icon, type IconName } from './src/components/Icon';
import { Onboarding } from './src/components/Onboarding';
import { ProModal } from './src/components/ProModal';
import { OrderConfirmModal, Toast } from './src/components/Overlays';
import { GuruSwitchModal } from './src/components/GuruSwitchModal';
import { StockDetailModal } from './src/components/StockDetail';
import { HomeScreen } from './src/screens/Home';
import { EngineScreen } from './src/screens/Engine';
import { BrokerScreen } from './src/screens/Broker';
import { SettingsScreen } from './src/screens/Settings';

const TABS: { key: Tab; labelKey: string; icon: IconName }[] = [
  { key: 'home', labelKey: 'tabs.home', icon: 'home' },
  { key: 'engine', labelKey: 'tabs.engine', icon: 'pulse' },
  { key: 'broker', labelKey: 'tabs.broker', icon: 'link' },
  { key: 'settings', labelKey: 'tabs.settings', icon: 'sliders' },
];

// 웹 검수 시 브라우저 기본 포커스 테두리를 없앤다.
if (Platform.OS === 'web' && typeof document !== 'undefined' && !document.getElementById('aq-style')) {
  const el = document.createElement('style');
  el.id = 'aq-style';
  el.textContent =
    '#aq-pro-sheet :focus, #aq-order-sheet :focus { outline: none !important; } input,textarea { outline: none !important; }';
  document.head.appendChild(el);
}

function Shell() {
  const { state } = useStore();
  const { t } = useI18n();
  const [tab, setTab] = useState<Tab>('home');
  const insets = useSafeInsets();
  const { width } = useWindowDimensions();
  const padBottom = padBottomOf(insets.bottom);

  if (!state.onboarded) {
    return (
      <View style={styles.page}>
        <StatusBar style="light" />
        <View style={[styles.shell, width > 560 && styles.shellWide]}>
          <Onboarding />
        </View>
      </View>
    );
  }

  const content =
    tab === 'home' ? (
      <HomeScreen go={setTab} />
    ) : tab === 'engine' ? (
      <EngineScreen />
    ) : tab === 'broker' ? (
      <BrokerScreen />
    ) : (
      <SettingsScreen />
    );

  return (
    <View style={styles.page}>
      <StatusBar style="light" />
      <View style={[styles.shell, width > 560 && styles.shellWide]}>
        <View style={{ flex: 1 }}>{content}</View>
        <View style={[styles.tabbar, { paddingBottom: padBottom }]}>
          {TABS.map((item) => {
            const on = tab === item.key;
            return (
              <Pressable
                key={item.key}
                onPress={() => setTab(item.key)}
                focusable={false}
                hitSlop={4}
                accessibilityLabel={`${t(item.labelKey)} tab`}
                style={styles.tab}
              >
                <Icon name={item.icon} size={22} color={on ? C.greenBright : C.textFaint} strokeWidth={on ? 2.2 : 1.8} />
                <Text
                  style={{
                    fontSize: 10,
                    marginTop: 3,
                    letterSpacing: 0.1,
                    fontWeight: on ? '700' : '500',
                    color: on ? C.text : C.textFaint,
                  }}
                  numberOfLines={1}
                >
                  {t(item.labelKey)}
                </Text>
                {on ? <View style={styles.tabDot} /> : null}
              </Pressable>
            );
          })}
        </View>
        <ProModal />
        <OrderConfirmModal />
        <GuruSwitchModal />
        <StockDetailModal />
        <Toast />
      </View>
      {/* 안드로이드 엣지투엣지 — 스크롤한 카드가 상태바 시계/아이콘 뒤로 비치지 않게 단색으로 가린다. */}
      <View pointerEvents="none" style={[styles.statusBackdrop, { height: insets.top }]} />
    </View>
  );
}

export default function App() {
  // SafeAreaProvider 는 폰트 로딩과 무관하게 항상 최상단에 둔다(인셋이 0으로 굳지 않게).
  return (
    <SafeAreaProvider>
      <Boot />
    </SafeAreaProvider>
  );
}

function Boot() {
  const [fontsLoaded, fontError] = useFonts({
    Oxanium_800ExtraBold: require('./assets/fonts/Oxanium-ExtraBold.ttf'),
    Oxanium_600SemiBold: require('./assets/fonts/Oxanium-SemiBold.ttf'),
  });

  useEffect(() => {
    if (Platform.OS === 'android') {
      try {
        NavigationBar.setStyle('light');
      } catch {
        // 구형 기기·미지원 조합은 넘어간다.
      }
    }
  }, []);

  // 폰트를 못 읽어도 화면은 뜨게 한다(그때는 시스템 서체).
  if (!fontsLoaded && !fontError) return <View style={styles.page} />;

  return (
    <StoreProvider>
      <Shell />
    </StoreProvider>
  );
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: Platform.OS === 'web' ? C.bgDeep : C.bg,
    alignItems: 'center',
    overflow: 'hidden',
  },
  statusBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    backgroundColor: C.bg,
    zIndex: 40,
  },
  shell: { flex: 1, width: '100%', backgroundColor: C.bg },
  shellWide: { maxWidth: 560, borderLeftWidth: 1, borderRightWidth: 1, borderColor: C.border },
  tabbar: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: C.border,
    backgroundColor: C.navBg,
    paddingTop: 8,
  },
  tab: { flex: 1, alignItems: 'center', paddingBottom: 2, outlineWidth: 0 } as object,
  tabDot: { width: 3, height: 3, borderRadius: 2, backgroundColor: C.greenBright, marginTop: 3 },
});

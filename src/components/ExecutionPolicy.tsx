import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { C, S, T } from '../theme';
import { useI18n } from '../i18n';
import { useStore } from '../store';
import { EXECUTION_MODES } from '../lib/execution';
import { Card } from './UI';
import { Icon } from './Icon';

/**
 * 실행 정책 — 신호만 만들지 / 모의 계좌에 자동 반영할지 / 증권사 전송 전에 확인할지.
 * 엔진 계산이 아니라 앱의 집행 방식이라 구루·투자 비중과 별개로 둔다.
 */
export function ExecutionPolicy() {
  const { state, setExecutionMode } = useStore();
  const { t } = useI18n();

  return (
    <Card style={{ marginTop: 10 }} pad={15}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
        <Icon name="sliders" size={14} color={C.greenBright} />
        <Text style={[T.h3, { fontSize: 13.5 }]} numberOfLines={1}>
          {t('rules.execMode')}
        </Text>
      </View>
      <View style={{ gap: 5, marginTop: 9 }}>
        {EXECUTION_MODES.map((m) => {
          const on = state.tuning.executionMode === m.id;
          return (
            <Pressable
              key={m.id}
              onPress={() => setExecutionMode(m.id)}
              focusable={false}
              accessibilityLabel={t(m.labelKey)}
              accessibilityState={{ selected: on }}
              style={[styles.row, on && { borderColor: C.greenLine, backgroundColor: C.greenBg }]}
            >
              <View style={[styles.radio, on && { borderColor: C.greenBright }]}>
                {on ? <View style={styles.radioDot} /> : null}
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[T.meta, { fontSize: 11.5, color: on ? C.text : C.textSub, fontWeight: '600' }]} numberOfLines={1}>
                  {t(m.labelKey)}
                </Text>
                <Text style={[T.meta, { fontSize: 9, lineHeight: 12.5, marginTop: 1 }]} numberOfLines={2}>
                  {t(m.noteKey)}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </View>
      <Text style={[T.meta, { fontSize: 9, lineHeight: 13, marginTop: 9, color: C.textFaint }]}>{t('rules.note')}</Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: S.radiusSm,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  radio: {
    width: 15,
    height: 15,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: C.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  radioDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: C.greenBright },
});

import React from 'react';
import { Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { C, S, T } from '../theme';
import { useI18n } from '../i18n';
import { useStore } from '../store';
import { guruById, pickBi } from '../data/gurus';
import { AUTO_TRADE_FILE, AUTO_TRADE_WORKFLOW } from '../lib/autoTradeConfig';
import { Btn, Card, Divider, Pill } from './UI';
import { Icon } from './Icon';

/**
 * 무인 엔진 설정 내보내기 — 2026-12-17.
 *
 * 저장소의 `auto-trade.config.json` 이 무인 러너가 읽는 유일한 전략 파일인데, 예전에는
 * `buffett · 100%` 로 고정돼 있었다. 이제 화면에서 고른 구루·투자 비중·손절선·MDD 한도를
 * 같은 모양의 JSON 으로 만들어 그대로 붙여 넣을 수 있게 한다.
 *
 * · 실계좌 자동 전환은 하지 않는다 — `TRADE_MODE` 는 여전히 DRY_RUN 기본이고, 이 카드는
 *   전략 값만 맞춘다.
 * · GitHub 토큰을 앱에 넣어 원클릭으로 쓰는 방식은 택하지 않았다(토큰을 폰에 두지 않는다).
 */
export function AutoTradeSync() {
  const { autoTradeConfigJson, guruId, allocationPct, risk } = useStore();
  const { t, lang } = useI18n();

  const share = async () => {
    try {
      await Share.share({
        title: AUTO_TRADE_FILE,
        message: autoTradeConfigJson,
      });
    } catch {
      // 공유 시트를 닫은 경우 — 무시한다.
    }
  };

  return (
    <Card style={{ marginTop: 10 }} pad={15}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
        <Icon name="pulse" size={14} color={C.blueBright} />
        <Text style={[T.h3, { fontSize: 13.5, flex: 1, minWidth: 0 }]} numberOfLines={1}>
          {t('autoTrade.title')}
        </Text>
        <Pill label={t('autoTrade.dryRun')} tone="amber" size="xs" />
      </View>
      <Text style={[T.meta, { fontSize: 9.5, lineHeight: 14, marginTop: 6 }]}>{t('autoTrade.body')}</Text>

      <View style={styles.summary}>
        <Row k={t('autoTrade.guru')} v={pickBi(guruById(guruId).name, lang)} />
        <Divider style={{ marginVertical: 5 }} />
        <Row k={t('autoTrade.alloc')} v={`${allocationPct}%`} />
        <Divider style={{ marginVertical: 5 }} />
        <Row
          k={t('risk.stopLoss')}
          v={risk.stopLoss.enabled ? `−${risk.stopLoss.pct}%` : t('common.off')}
        />
        <Divider style={{ marginVertical: 5 }} />
        <Row k={t('risk.mdd')} v={risk.mdd.enabled ? `−${risk.mdd.pct}%` : t('common.off')} />
      </View>

      <Text style={[T.micro, { fontSize: 8.5, marginTop: 10 }]}>{AUTO_TRADE_FILE}</Text>
      <View style={styles.code}>
        <Text style={{ fontSize: 10, lineHeight: 15, color: C.textSub, fontFamily: 'monospace' }} selectable>
          {autoTradeConfigJson.trim()}
        </Text>
      </View>

      <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
        <Btn label={t('autoTrade.share')} variant="outline" small icon="link" onPress={share} style={{ flex: 1 }} />
      </View>
      <Text style={[T.meta, { fontSize: 9, lineHeight: 13, marginTop: 8, color: C.textFaint }]} numberOfLines={3}>
        {t('autoTrade.howto', { file: AUTO_TRADE_FILE, workflow: AUTO_TRADE_WORKFLOW })}
      </Text>
      <Text style={[T.meta, { fontSize: 9, lineHeight: 13, marginTop: 4, color: C.amberBright }]} numberOfLines={2}>
        {t('autoTrade.noLive')}
      </Text>
    </Card>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
      <Text style={[T.meta, { fontSize: 10.5 }]} numberOfLines={1}>
        {k}
      </Text>
      <Text style={[T.numSm, { fontSize: 11.5, color: C.text }]} numberOfLines={1}>
        {v}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  summary: {
    marginTop: 10,
    padding: 10,
    borderRadius: S.radiusSm,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.bg,
  },
  code: {
    marginTop: 4,
    padding: 10,
    borderRadius: S.radiusSm,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.surfaceAlt,
  },
});

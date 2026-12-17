import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { C, T } from '../theme';
import { useI18n } from '../i18n';
import { useStore } from '../store';
import { buildBriefing, type BriefingTone } from '../lib/briefing';
import { pickBi } from '../data/gurus';
import { Card, Pill } from './UI';
import { Icon } from './Icon';

type PillTone = 'green' | 'red' | 'amber' | 'blue' | 'purple' | 'gold' | 'neutral' | 'outline';

const TONE: Record<BriefingTone, { fg: string; bg: string; pill: PillTone }> = {
  riskOn: { fg: C.greenBright, bg: C.greenBg, pill: 'green' },
  neutral: { fg: C.blueBright, bg: C.blueBg, pill: 'blue' },
  caution: { fg: C.amberBright, bg: C.amberBg, pill: 'amber' },
  riskOff: { fg: C.redBright, bg: C.redBg, pill: 'red' },
};

/**
 * 홈 맨 위 'AI 한 줄 브리핑' — 시장 온도 + 지금 따라가는 구루·투자 비중.
 */
export function BriefingCard() {
  const { market, regime, guru, allocationPct } = useStore();
  const { t, lang } = useI18n();

  const brief = useMemo(
    () =>
      buildBriefing({
        regime: regime.regime,
        spxVsMa200Pct: regime.spxVsMa200Pct,
        vix: market?.vix.price ?? Number.NaN,
      }),
    [regime.regime, regime.spxVsMa200Pct, market?.vix.price],
  );
  const tone = TONE[brief.tone];
  const line = t(brief.lineKey, { ...brief.params, guru: pickBi(guru.name, lang), alloc: allocationPct });

  return (
    <Card pad={15} style={{ marginBottom: 10 }}>
      <View style={styles.head}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, flexShrink: 1 }}>
          <View style={[styles.badge, { backgroundColor: tone.bg }]}>
            <Icon name="pulse" size={13} color={tone.fg} strokeWidth={2.3} />
          </View>
          <Text style={[T.micro, { fontSize: 9.5 }]} numberOfLines={1}>
            {t('briefing.title').toUpperCase()}
          </Text>
        </View>
        <Pill label={t(brief.verdictKey)} tone={tone.pill} size="xs" />
      </View>

      <Text style={styles.line} numberOfLines={4}>
        {market ? line : t('common.loading')}
      </Text>

      <View style={styles.chips}>
        <Pill
          label={`${t('briefing.following')} ${pickBi(guru.name, lang)}`}
          tone="neutral"
          size="xs"
          icon="target"
        />
        <Pill
          label={t('briefing.allocChip', { pct: allocationPct })}
          tone={allocationPct >= 100 ? 'green' : 'blue'}
          size="xs"
          icon="sliders"
        />
      </View>

      <Text style={[T.meta, { fontSize: 9, lineHeight: 13, marginTop: 9, color: C.textFaint }]} numberOfLines={2}>
        {t('briefing.note')}
      </Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  badge: { width: 22, height: 22, borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
  line: { fontSize: 13.5, lineHeight: 20, fontWeight: '600', letterSpacing: -0.15, color: C.text, marginTop: 9 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
});

import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { C, T } from '../theme';
import { useI18n } from '../i18n';
import { configFor, useStore } from '../store';
import { buildBriefing, type BriefingTone } from '../lib/briefing';
import { sectorScoresFor } from '../lib/sectors';
import { buildRecords } from '../lib/strategy';
import { SECTOR_LABEL_KEY } from '../data/universe';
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
 * 홈 맨 위 'AI 한 줄 브리핑'.
 * 스캔을 돌리기 전에도 라이브 시세로 주도 섹터를 계산해 문장을 채운다.
 */
export function BriefingCard() {
  const { state, market, regime, btcRule, mode } = useStore();
  const { t } = useI18n();
  const year = new Date().getFullYear();
  const triple = mode === 'TRIPLE';

  const live = useMemo(() => {
    if (!market) return null;
    const scores = sectorScoresFor(buildRecords(market), configFor(state));
    const top = Object.entries(scores).sort((a, b) => b[1] - a[1])[0];
    return top ? { sector: top[0], score: top[1] } : null;
  }, [market, state]);

  const leader = state.scan?.leader ?? live?.sector ?? null;
  const score =
    leader && state.scan?.sectorScores?.[leader] !== undefined
      ? state.scan.sectorScores[leader]
      : live?.score ?? null;

  const brief = buildBriefing({
    regime: regime.regime,
    spxVsMa200Pct: regime.spxVsMa200Pct,
    vix: market?.vix.price ?? Number.NaN,
    btcRule,
    year,
    leader,
    leaderScore: score,
  });
  const tone = TONE[brief.tone];
  const leaderLabel = leader ? t(SECTOR_LABEL_KEY[leader] ?? leader) : t('briefing.noLeader');
  // 13F 메인 모드에는 5x·BTC 문장이 맞지 않는다 — 같은 어조로 13F/대기 관점 문장을 쓴다.
  const lineKey = triple ? brief.lineKey : `briefing.tf.${brief.tone}`;
  const line = t(lineKey, { ...brief.params, btc: t(`briefing.btc.${btcRule}`), leader: leaderLabel });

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
          label={`${t('briefing.leader')} ${leaderLabel}${score !== null ? ` · ${score.toFixed(0)}` : ''}`}
          tone="neutral"
          size="xs"
          icon="target"
        />
        <Pill
          label={
            triple
              ? t('briefing.btcChip', { year, btc: t(`btc.${btcRule}`) })
              : t('briefing.tfChip')
          }
          tone={triple && btcRule !== 'HOLD' ? 'red' : 'green'}
          size="xs"
          icon={triple ? 'bitcoin' : 'layers'}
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

import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { C, S, T } from '../theme';
import { useI18n } from '../i18n';
import { useStore } from '../store';
import { TF_CLONE_PCT, TF_DEFENSE_PCT, TF_SLEEVES, TF_DIP_RULES } from '../data/thirteenF';
import { TF_BACKTESTS, TF_ANNUAL_RETURNS, TF_DIP_STATS, TF_STATIC_ONLY } from '../data/backtest';
import { fmtMoney } from '../lib/format';
import { AnnualBars } from './Charts';
import { Card, Divider, InfoNote, Pill } from './UI';
import { Icon } from './Icon';

const signed = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}%`;

/**
 * '13F 클론 + 방어·급락' 모드 카드 — 엔진 탭에서만, 그 모드를 고른 동안만 보인다.
 *
 * 왼쪽: 70% 13F 클론 슬리브(Duquesne · Renaissance) 고정 비중
 * 오른쪽: 30% 방어·급락 대기(SGOV 24% · GLD 6%)와 급락 규칙(−12% 진입 / +5% / −7% / 10일)
 * 아래: '최신 13F 종목 고정 기준(사후 편향 주의)' 고지 — 이 숫자를 성과 약속이 아니라 규칙 성격으로 읽으라고 적는다.
 */
export function ThirteenFCard() {
  const { state, mode } = useStore();
  const { t } = useI18n();
  if (mode !== 'THIRTEEN_F') return null;

  // 다른 모드(트리플 엔진) 포지션이 남아 있으면 목표 비중이 흐트러진다 — 솔직하게 알린다.
  const foreign = state.book.positions.some(
    (p) => p.track !== 'TF_CLONE' && p.track !== 'TF_DIP' && p.track !== 'DEFENSE_PARKING',
  );

  return (
    <Card style={{ marginTop: 12 }} pad={15} tone="green">
      <View style={styles.head}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, flex: 1, minWidth: 0 }}>
          <Icon name="layers" size={15} color={C.blueBright} />
          <Text style={[T.micro, { color: C.text }]} numberOfLines={1}>
            {t('tf.title').toUpperCase()}
          </Text>
        </View>
        <Pill label={`${TF_CLONE_PCT} : ${TF_DEFENSE_PCT}`} tone="green" size="xs" />
      </View>
      <Text style={[T.meta, { fontSize: 10.5, lineHeight: 15, marginTop: 6 }]}>{t('tf.subtitle')}</Text>

      {/* 70% 13F 클론 */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 12 }}>
        <Text style={[T.micro, { fontSize: 9, flex: 1 }]} numberOfLines={1}>
          {t('tf.clone').toUpperCase()}
        </Text>
        <Pill label={`${TF_CLONE_PCT}%`} tone="blue" size="xs" />
      </View>
      {TF_SLEEVES.map((s) => (
        <View key={s.id} style={styles.sleeve}>
          <View style={styles.sleeveHead}>
            <Text style={[T.h3, { fontSize: 13 }]} numberOfLines={1}>
              {s.id === 'DUQUESNE' ? t('tf.duquesne') : t('tf.renaissance')}
            </Text>
            <Text style={[T.meta, { fontSize: 9.5 }]}>{s.weightPct}%</Text>
          </View>
          {s.holdings.map((h) => (
            <View key={h.ticker} style={styles.holdingRow}>
              <Text style={[T.bodySm, { flex: 1, color: C.text, fontWeight: '700', fontSize: 12.5 }]} numberOfLines={1}>
                {h.ticker}
              </Text>
              <Text style={[T.numSm, { fontSize: 12, color: C.textSub }]}>{h.weightPct}%</Text>
              <Text style={[T.meta, { fontSize: 9.5, width: 48, textAlign: 'right' }]} numberOfLines={1}>
                {((s.weightPct * h.weightPct) / 100).toFixed(2)}%
              </Text>
            </View>
          ))}
        </View>
      ))}

      <Divider style={{ marginVertical: 11 }} />

      {/* 30% 방어·급락 대기 */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Icon name="shield" size={13} color={C.gold} />
        <Text style={[T.micro, { fontSize: 9, flex: 1 }]} numberOfLines={1}>
          {t('tf.defense').toUpperCase()}
        </Text>
        <Pill label={`${TF_DEFENSE_PCT}%`} tone="gold" size="xs" />
      </View>
      <Text style={[T.meta, { fontSize: 10.5, lineHeight: 15, marginTop: 7 }]}>{t('tf.defenseBody')}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 8 }}>
        <Pill label="SGOV 24%" tone="neutral" size="xs" />
        <Pill label="GLD 6%" tone="neutral" size="xs" />
        <Pill label="SGOV → DIP" tone="blue" size="xs" />
      </View>

      <View style={styles.dipBox}>
        <Text style={[T.micro, { fontSize: 9 }]}>{t('tf.dipRules').toUpperCase()}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 6 }}>
          <Pill label={`${signed(TF_DIP_RULES.entryDrawdownPct)}`} tone="green" size="xs" />
          <Pill label={`TP ${signed(TF_DIP_RULES.takeProfitPct)}`} tone="green" size="xs" />
          <Pill label={`SL ${signed(TF_DIP_RULES.stopLossPct)}`} tone="red" size="xs" />
          <Pill label={`${TF_DIP_RULES.maxHoldDays}일`} tone="amber" size="xs" />
          <Pill label={`${Math.round(TF_DIP_RULES.perEntryPct * 100)}% / 건`} tone="neutral" size="xs" />
        </View>
        <Text style={[T.meta, { fontSize: 10, lineHeight: 14, marginTop: 7 }]}>{t('tf.dipBody')}</Text>
      </View>

      <Text style={[T.meta, { fontSize: 10, lineHeight: 14, marginTop: 9 }]}>{t('tf.rebalanceBody')}</Text>

      {foreign ? (
        <View style={{ marginTop: 10 }}>
          <InfoNote icon="alert" body={t('tf.cleanBook')} tone="amber" />
        </View>
      ) : null}

      {/* 사후 편향 고지 — 이 카드를 지우거나 문장을 약하게 바꾸지 않는다 */}
      <View style={styles.warnBox}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Icon name="info" size={12} color={C.amberBright} />
          <Text style={[T.micro, { fontSize: 8.5, flex: 1, color: C.amberBright }]} numberOfLines={2}>
            {t('tf.lookahead').toUpperCase()}
          </Text>
        </View>
        <Text style={[T.meta, { fontSize: 9.5, lineHeight: 14, marginTop: 6, color: C.textSub }]}>
          {t('tf.lookaheadBody')}
        </Text>
      </View>
    </Card>
  );
}

/**
 * 13F 모드의 '백테스트 요약' 카드 — 이제 메인 전략의 카드다.
 *
 * 숫자는 2015-01-02 ~ 2026-12-14 일간 실행(scratch/tf_backtest.py) 그대로이고,
 * 종목·비중은 **최신 13F 고정**이라는 사후 편향을 카드 안에 같이 적는다. 급락 규칙을 끈
 * 비교값(TF_STATIC_ONLY)도 옆에 둔다 — 수익률은 올렸지만 낙폭도 키운 사실을 숨기지 않는다.
 */
export function ThirteenFBacktestNote() {
  const { state } = useStore();
  const { t } = useI18n();
  const currency = state.currency;
  const full = TF_BACKTESTS[0];
  const recent = TF_BACKTESTS[1];

  return (
    <View style={{ marginTop: 18 }}>
      <Card pad={15} tone="green">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Icon name="flask" size={15} color={C.greenBright} />
          <Text style={[T.micro, { flex: 1, color: C.text }]} numberOfLines={1}>
            {t('tf.backtestTitle').toUpperCase()}
          </Text>
          <Pill label={t('tf.lookaheadPill')} tone="amber" size="xs" />
        </View>
        <Text style={[T.bodySm, { fontSize: 11.5, lineHeight: 16, color: C.text, fontWeight: '700', marginTop: 5 }]}>
          {t('tf.btStrategy')}
        </Text>

        {/* 두 구간 — 케이그·MDD·S&P 500 보유 비교 */}
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 11 }}>
          {[full, recent].map((b) => (
            <View key={b.key} style={styles.btBox}>
              <Text style={[T.meta, { fontSize: 9.5 }]} numberOfLines={1}>
                {t(b.labelKey)}
              </Text>
              <Text style={[T.num, { marginTop: 3, color: C.greenBright, fontSize: 20 }]} numberOfLines={1}>
                +{b.cagrPct.toFixed(2)}%
              </Text>
              <Text style={[T.meta, { fontSize: 9, marginTop: 1 }]}>{t('engine.cagr')}</Text>
              <Text style={[T.meta, { fontSize: 9.5, marginTop: 6, color: C.redBright }]} numberOfLines={1}>
                {t('engine.mdd')} {b.mddPct.toFixed(2)}%
              </Text>
              <Text style={[T.meta, { fontSize: 9, marginTop: 2 }]} numberOfLines={1}>
                {t('engine.spyHold', { cagr: b.spyCagrPct.toFixed(1) })}
              </Text>
            </View>
          ))}
        </View>

        {/* 세부 지표 — 급락 매매 통계와 급락 규칙을 끈 비교값 */}
        <View style={{ flexDirection: 'row', gap: 6, marginTop: 10 }}>
          <View style={styles.metricTag}>
            <Text style={[T.micro, { fontSize: 8.5, letterSpacing: 0.6 }]} numberOfLines={1}>
              {t('engine.sharpe').toUpperCase()}
            </Text>
            <Text style={[T.numSm, { fontSize: 13, marginTop: 1, color: C.blueBright }]}>{full.sharpe.toFixed(2)}</Text>
          </View>
          <View style={styles.metricTag}>
            <Text style={[T.micro, { fontSize: 8.5, letterSpacing: 0.6 }]} numberOfLines={1}>
              {t('tf.btDips').toUpperCase()}
            </Text>
            <Text style={[T.numSm, { fontSize: 13, marginTop: 1, color: C.greenBright }]}>
              {TF_DIP_STATS.trades.toLocaleString()}
            </Text>
          </View>
          <View style={styles.metricTag}>
            <Text style={[T.micro, { fontSize: 8.5, letterSpacing: 0.6 }]} numberOfLines={1}>
              {t('tf.btWin').toUpperCase()}
            </Text>
            <Text style={[T.numSm, { fontSize: 13, marginTop: 1, color: C.gold }]}>{TF_DIP_STATS.winRatePct.toFixed(0)}%</Text>
          </View>
        </View>

        <Text style={[T.meta, { fontSize: 9, marginTop: 6, color: C.textFaint }]} numberOfLines={2}>
          {t('tf.btDipBreak', { tp: TF_DIP_STATS.takeProfit, sl: TF_DIP_STATS.stopLoss, time: TF_DIP_STATS.timeExit })}
        </Text>

        <View style={{ marginTop: 13 }}>
          <Text style={[T.micro, { fontSize: 9, marginBottom: 6 }]}>{t('tf.btAnnual').toUpperCase()}</Text>
          <AnnualBars data={TF_ANNUAL_RETURNS.map((a) => ({ year: a.year, pct: a.pct }))} />
        </View>

        <Divider style={{ marginVertical: 12 }} />
        <Text style={[T.meta, { fontSize: 10, lineHeight: 15 }]} numberOfLines={3}>
          {t('tf.btNoDip', {
            cagr: TF_STATIC_ONLY.cagrPct.toFixed(2),
            mdd: TF_STATIC_ONLY.mddPct.toFixed(2),
          })}
        </Text>
        <Text style={[T.meta, { fontSize: 10, lineHeight: 15, marginTop: 7, color: C.textSub }]} numberOfLines={4}>
          {t('tf.btNote', { start: full.start, end: full.end, final: fmtMoney(full.finalUsd, currency) })}
        </Text>
        <Text style={[T.meta, { fontSize: 9.5, lineHeight: 14, marginTop: 8, color: C.amberBright }]} numberOfLines={4}>
          {t('tf.btCaveat')}
        </Text>
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sleeve: {
    marginTop: 8,
    padding: 10,
    borderRadius: S.radiusSm,
    backgroundColor: C.bg,
    borderWidth: 1,
    borderColor: C.border,
  },
  sleeveHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 5 },
  holdingRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 2.5 },
  dipBox: {
    marginTop: 10,
    padding: 10,
    borderRadius: S.radiusSm,
    backgroundColor: C.surfaceAlt,
    borderWidth: 1,
    borderColor: C.border,
  },
  warnBox: {
    marginTop: 11,
    padding: 10,
    borderRadius: S.radiusSm,
    backgroundColor: C.amberBg,
    borderWidth: 1,
    borderColor: 'rgba(245,158,11,0.35)',
  },
  btBox: {
    flex: 1,
    minWidth: 0,
    backgroundColor: C.bg,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: S.radiusSm,
    padding: 10,
  },
  metricTag: {
    flex: 1,
    minWidth: 0,
    backgroundColor: C.surfaceAlt,
    borderRadius: 10,
    paddingVertical: 6,
    paddingHorizontal: 8,
  },
});

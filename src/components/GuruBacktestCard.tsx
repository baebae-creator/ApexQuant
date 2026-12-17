import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { C, S, T } from '../theme';
import { useI18n } from '../i18n';
import { useStore } from '../store';
import { GURU_BACKTESTS, pickBi } from '../data/gurus';
import { backtestPair, type AllocRun } from '../lib/backtestView';
import { fmtMoney } from '../lib/format';
import { AnnualBars } from './Charts';
import { Card, Divider, Pill } from './UI';
import { Icon } from './Icon';

/**
 * 구루 클론 백테스트 — **순수 100% 수치**와 **내 투자 비중을 적용한 참고 수치**를 나란히.
 *
 * · 왼쪽: 그 구루 북을 100% 따라갔을 때의 실측(CAGR·MDD·샤프·최종 자산).
 * · 오른쪽: 내가 고른 비중만큼만 태우고 나머지를 현금(수익 0%)으로 뒀을 때의 단순 비례 환산.
 * · 사후 편향 고지는 지우지 않는다(현재 13F 를 과거에 미리 알았다고 가정한 값이다).
 */
export function GuruBacktestCard() {
  const { state, guru, allocationPct } = useStore();
  const { t, lang } = useI18n();
  const { pure, mine } = useMemo(() => backtestPair(guru.bt?.pure, allocationPct), [guru.bt?.pure, allocationPct]);
  const annual = mine?.annual ?? pure?.annual ?? null;
  const spy = GURU_BACKTESTS.spy;

  return (
    <Card style={{ marginTop: 12 }} pad={15}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Icon name="flask" size={15} color={C.greenBright} />
        <Text style={[T.bodySm, { fontSize: 11.5, lineHeight: 16, color: C.text, fontWeight: '700', flex: 1 }]} numberOfLines={2}>
          {pickBi(guru.name, lang)} · {guru.fundShort}
        </Text>
        <Pill label={t('guru.lookaheadPill')} tone="amber" size="xs" />
      </View>

      {pure ? (
        <>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 11 }}>
            <RunBox label={t('guru.btPure')} run={pure} tone={C.greenBright} />
            <RunBox label={t('guru.btMine', { pct: allocationPct })} run={mine ?? pure} tone={C.blueBright} />
          </View>
          <Text style={[T.meta, { fontSize: 9, marginTop: 6, color: C.textFaint }]} numberOfLines={2}>
            {t('guru.btNote', {
              start: GURU_BACKTESTS.start,
              end: GURU_BACKTESTS.end,
              final: fmtMoney(pure.finalUsd, state.currency),
            })}
          </Text>
          {mine && mine.allocPct !== 100 ? (
            <Text style={[T.meta, { fontSize: 9, marginTop: 3, color: C.textFaint }]} numberOfLines={3}>
              {t('guru.btScaledNote', {
                pct: allocationPct,
                final: fmtMoney(mine.finalUsd, state.currency),
                cash: 100 - allocationPct,
              })}
            </Text>
          ) : null}
          {spy ? (
            <Text style={[T.meta, { fontSize: 9, marginTop: 3, color: C.textFaint }]} numberOfLines={1}>
              {t('guru.btSpy', { cagr: spy.cagrPct.toFixed(2), mdd: spy.mddPct.toFixed(2) })}
            </Text>
          ) : null}
          {annual ? (
            <View style={{ marginTop: 12 }}>
              <Text style={[T.micro, { fontSize: 9, marginBottom: 6 }]}>
                {t('guru.annualPaid', { pct: allocationPct }).toUpperCase()}
              </Text>
              <AnnualBars data={Object.entries(annual).map(([year, pct]) => ({ year: Number(year), pct }))} />
            </View>
          ) : null}
          <Divider style={{ marginVertical: 11 }} />
        </>
      ) : (
        <View style={{ marginTop: 10 }}>
          <Text style={[T.meta, { fontSize: 10, lineHeight: 15 }]}>{t('guru.noBacktest')}</Text>
          {guru.return13f ? (
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 9 }}>
              <View style={styles.box}>
                <Text style={[T.meta, { fontSize: 9.5 }]}>{t('guru.return1y')}</Text>
                <Text
                  style={[T.num, { marginTop: 3, color: guru.return13f.oneYear >= 0 ? C.greenBright : C.redBright, fontSize: 20 }]}
                  numberOfLines={1}
                >
                  {guru.return13f.oneYear >= 0 ? '+' : ''}
                  {guru.return13f.oneYear.toFixed(1)}%
                </Text>
                <Text style={[T.meta, { fontSize: 9, marginTop: 1 }]}>{t('guru.return13fNote')}</Text>
              </View>
              <View style={styles.box}>
                <Text style={[T.meta, { fontSize: 9.5 }]}>{t('guru.returnQ')}</Text>
                <Text
                  style={[T.num, { marginTop: 3, color: guru.return13f.quarter >= 0 ? C.greenBright : C.redBright, fontSize: 20 }]}
                  numberOfLines={1}
                >
                  {guru.return13f.quarter >= 0 ? '+' : ''}
                  {guru.return13f.quarter.toFixed(1)}%
                </Text>
                <Text style={[T.meta, { fontSize: 9, marginTop: 1 }]}>{t('guru.return13fNote')}</Text>
              </View>
            </View>
          ) : null}
        </View>
      )}

      {guru.history ? (
        <Text style={[T.meta, { fontSize: 10, lineHeight: 15 }]} numberOfLines={3}>
          {t('guru.history')} · {guru.history.cagrPct.toFixed(1)}% (
          {t('guru.historyBasis', { period: guru.history.period, basis: pickBi(guru.history.basis, lang) })})
        </Text>
      ) : null}
      {guru.note ? (
        <Text style={[T.meta, { fontSize: 9.5, lineHeight: 14, marginTop: 7, color: C.textSub }]} numberOfLines={4}>
          {pickBi(guru.note, lang)}
        </Text>
      ) : null}
      <Text style={[T.meta, { fontSize: 9, lineHeight: 13, marginTop: 8, color: C.amberBright }]} numberOfLines={4}>
        {t('guru.btCaveat')}
      </Text>
      <Text style={[T.meta, { fontSize: 9, lineHeight: 13, marginTop: 4, color: C.textFaint }]} numberOfLines={2}>
        {t('engine.disclaimerBacktest')}
      </Text>
    </Card>
  );
}

function RunBox({ label, run, tone }: { label: string; run: AllocRun; tone: string }) {
  const { t } = useI18n();
  return (
    <View style={styles.box}>
      <Text style={[T.meta, { fontSize: 9.5 }]} numberOfLines={1}>
        {label}
      </Text>
      <Text style={[T.num, { marginTop: 3, color: tone, fontSize: 20 }]} numberOfLines={1}>
        {run.cagrPct >= 0 ? '+' : ''}
        {run.cagrPct.toFixed(2)}%
      </Text>
      <Text style={[T.meta, { fontSize: 9, marginTop: 1 }]}>{t('guru.btCagr')}</Text>
      <Text style={[T.meta, { fontSize: 9.5, marginTop: 6, color: C.redBright }]} numberOfLines={1}>
        {t('guru.btMdd')} {run.mddPct.toFixed(2)}%
      </Text>
      <Text style={[T.meta, { fontSize: 9, marginTop: 2 }]} numberOfLines={1}>
        {t('guru.btSharpe')} {run.sharpe.toFixed(2)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    flex: 1,
    minWidth: 0,
    backgroundColor: C.bg,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: S.radiusSm,
    padding: 10,
  },
});

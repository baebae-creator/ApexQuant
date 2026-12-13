import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { C, REGIME_COLOR, S, T, TRACK_COLORS, TRACK_LABEL_KEY } from '../theme';
import { useI18n } from '../i18n';
import { useStore } from '../store';
import { padBottomOf, useSafeInsets } from '../lib/insets';
import { fmtMoney, fmtPct, fmtTimeAgo } from '../lib/format';
import { ANNUAL_RETURNS, BACKTESTS } from '../data/backtest';
import { SECTOR_LABEL_KEY, yearsSinceLastPandemic } from '../data/universe';
import { dayKey, signalTitleKey } from '../lib/strategy';
import type { EngineEvent } from '../engine/tripleEngine';
import { Btn, Card, Divider, InfoNote, Pill, SectionTitle, Toggle } from '../components/UI';
import { Icon } from '../components/Icon';
import { AnnualBars, SectorBars } from '../components/Charts';
import { StrategyRules } from '../components/StrategyRules';
import { SelectionCriteria } from '../components/SelectionCriteria';

type ScenarioKind = 'pandemic' | 'long' | 'bounce' | 'overheat' | 'btc';
const SCENARIOS: ScenarioKind[] = ['pandemic', 'long', 'bounce', 'overheat', 'btc'];

export function EngineScreen() {
  const {
    state,
    scan,
    scanning,
    scanError,
    market,
    pendingSignals,
    executeSignal,
    executeAll,
    dismissSignal,
    setAutoExecute,
    runScenario,
    openPro,
    nav,
    btcRow,
    btcRule,
    openDetail,
    positionRows,
  } = useStore();
  const { t, lang } = useI18n();
  const insets = useSafeInsets();
  const [scenarioKind, setScenarioKind] = useState<ScenarioKind>('pandemic');
  const [result, setResult] = useState<{ kind: ScenarioKind; events: EngineEvent[]; nav: number; cash: number; summary: string[] } | null>(null);

  const info = state.scan;
  const regime = info?.regime.regime ?? 'NORMAL';
  const regimeTone = REGIME_COLOR[regime];
  const executedToday = state.signals.filter((s) => s.status === 'executed' && s.day === dayKey());
  const sectorLabel = (s: string) => t(SECTOR_LABEL_KEY[s] ?? s);
  const krwBig = (v: number, l: 'en' | 'ko') =>
    l === 'ko'
      ? `₩${Math.round(v / 1e8).toLocaleString()}억`
      : v >= 1e12
        ? `₩${(v / 1e12).toFixed(2)}T`
        : `₩${(v / 1e9).toFixed(1)}B`;
  const eventTitle = (e: EngineEvent) => t(signalTitleKey(e.action), { n: e.step ?? 1 });
  const eventReason = (e: EngineEvent) =>
    e.reasonCode
      ? t(`reason.${e.reasonCode}`, {
          ...(e.reasonParams ?? {}),
          year: new Date().getFullYear(),
          targetPct: e.reasonParams?.targetPct ?? Math.round(state.tuning.takeProfitPct * 100),
        })
      : e.action === 'BUY_LONG_400X'
        ? `${t('settings.discount')} ${fmtPct(Number(e.reasonParams?.discountPct ?? 0))}`
        : '';

  const runSelected = () => {
    const r = runScenario(scenarioKind);
    setResult({ kind: scenarioKind, ...r });
  };

  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={{ paddingTop: insets.top + 10, paddingBottom: padBottomOf(insets.bottom) + 24, paddingHorizontal: S.screenX }}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.header}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[T.h1]}>{t('engine.title')}</Text>
          <Text style={[T.meta, { marginTop: 3 }]} numberOfLines={2}>
            {t('engine.subtitle')}
          </Text>
        </View>
        <Btn
          label={scanning ? t('engine.scanning') : t('engine.runScan')}
          variant="green"
          small
          icon="refresh"
          onPress={() => scan(true)}
          disabled={scanning}
        />
      </View>

      <View style={styles.statusRow}>
        <Pill label={t(`regime.${regime}`)} tone={regime === 'OVERHEAT' ? 'amber' : regime === 'PANIC' ? 'red' : 'green'} size="xs" />
        <Text style={[T.meta, { fontSize: 10.5, flexShrink: 1 }]} numberOfLines={1}>
          {info ? t('engine.lastScan', { time: fmtTimeAgo(info.at, lang) }) : t('home.never')}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginLeft: 'auto' }}>
          <View
            style={[
              styles.dot,
              { backgroundColor: !market ? C.textFaint : market.offline ? C.amber : C.green },
            ]}
          />
          <Text style={[T.meta, { fontSize: 10.5, color: market?.offline ? C.amberBright : C.textSub }]} numberOfLines={1}>
            {!market
              ? '—'
              : market.offline
                ? t('engine.offlineData')
                : t('engine.liveAt', { time: hhmmss(market.fetchedAt) })}
          </Text>
        </View>
      </View>
      {scanError ? (
        <View style={{ marginTop: 10 }}>
          <InfoNote icon="alert" body={t(scanError)} tone="amber" />
        </View>
      ) : null}

      {/* 전략 & 규칙 — 프리셋 3종 + 커스텀 규칙 */}
      <View style={{ marginTop: 14 }}>
        <StrategyRules />
      </View>

      {/* 엄격 선정 기준 4줄 — 1위 후보를 실제 숫자로 검사 */}
      <SelectionCriteria />

      {/* BTC 4년 주기 */}
      <Card style={{ marginTop: 12 }} pad={15} tone={btcRule === 'HOLD' ? 'green' : 'red'}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
            <Icon name="bitcoin" size={15} color={C.gold} />
            <Text style={[T.micro]}>{t('engine.btcPolicy').toUpperCase()}</Text>
          </View>
          <Pill
            label={`${new Date().getFullYear()} · ${t(`btc.${btcRule}`)}`}
            tone={btcRule === 'HOLD' ? 'green' : 'red'}
            size="xs"
          />
        </View>
        <View style={{ flexDirection: 'row', gap: 6, marginTop: 11 }}>
          {btcRow.map((row, i) => {
            const on = i === 0;
            const hold = row.action === 'HOLD';
            return (
              <View
                key={row.year}
                style={[
                  styles.btcYear,
                  { borderColor: on ? (hold ? C.greenLine : 'rgba(239,68,68,0.45)') : C.border, backgroundColor: on ? (hold ? C.greenBg : C.redBg) : C.surfaceAlt },
                ]}
              >
                <Text style={[T.numSm, { fontSize: 13 }]}>{row.year}</Text>
                <Text
                  style={[T.meta, { fontSize: 8, lineHeight: 10, marginTop: 3, color: hold ? C.greenBright : C.redBright, textAlign: 'center' }]}
                  numberOfLines={2}
                >
                  {t(`btc.${row.action}`)}
                </Text>
              </View>
            );
          })}
        </View>
        <Text style={[T.meta, { fontSize: 10.5, lineHeight: 15, marginTop: 10 }]}>{t('engine.btcPolicyBody')}</Text>
      </Card>

      {/* 신기술 주도주 영구 보유 — 매년 그 해 이익의 2% */}
      <Card style={{ marginTop: 12 }} pad={15}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, flex: 1, minWidth: 0 }}>
            <Icon name="layers" size={15} color={C.greenBright} />
            <Text style={[T.micro]} numberOfLines={1}>
              {t('engine.foreverTech').toUpperCase()}
            </Text>
          </View>
          <Pill label={t('engine.foreverTechPct')} tone="green" size="xs" />
        </View>
        <Text style={[T.meta, { fontSize: 10.5, lineHeight: 15, marginTop: 9 }]}>{t('engine.foreverTechBody')}</Text>
        {info?.foreverTech ? (
          <View style={{ marginTop: 11, gap: 7 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text style={[T.meta, { fontSize: 10.5, flex: 1 }]}>{t('engine.foreverTechLeader')}</Text>
              <Text style={[T.bodySm, { color: C.text, fontWeight: '700' }]} numberOfLines={1}>
                {info.foreverTech.leader
                  ? `${info.foreverTech.leader} · ${sectorLabel(info.foreverTech.sector ?? '')}`
                  : t('engine.foreverTechNone')}
              </Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text style={[T.meta, { fontSize: 10.5, flex: 1 }]}>{t('engine.foreverTechProfit')}</Text>
              <Text style={[T.numSm, { fontSize: 12.5, color: info.foreverTech.annualProfit > 0 ? C.greenBright : C.textSub }]}>
                {fmtMoney(info.foreverTech.annualProfit, state.currency)}
              </Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text style={[T.meta, { fontSize: 10.5, flex: 1 }]}>{t('engine.foreverTechSeed')}</Text>
              <Text style={[T.numSm, { fontSize: 12.5 }]}>{fmtMoney(info.foreverTech.amount, state.currency)}</Text>
            </View>
            <Pill
              label={
                info.foreverTech.seeded
                  ? t('engine.foreverTechDone', { year: info.foreverTech.year, ticker: info.foreverTech.leader ?? '—' })
                  : t('engine.foreverTechWait')
              }
              tone={info.foreverTech.seeded ? 'green' : info.foreverTech.leader ? 'amber' : 'neutral'}
              size="xs"
            />
          </View>
        ) : (
          <Text style={[T.meta, { fontSize: 10.5, marginTop: 9 }]}>{t('engine.foreverTechScanFirst')}</Text>
        )}
        {positionRows.filter((r) => r.position.track === 'FOREVER_TECH').length ? (
          <View style={{ marginTop: 11 }}>
            <Divider style={{ marginBottom: 9 }} />
            {positionRows
              .filter((r) => r.position.track === 'FOREVER_TECH')
              .map((r) => (
                <View key={r.position.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                  <Text style={[T.h3, { fontSize: 13, width: 62 }]} numberOfLines={1}>
                    {r.position.ticker}
                  </Text>
                  <Text style={[T.meta, { fontSize: 10, flex: 1 }]} numberOfLines={1}>
                    {t('engine.foreverTechHold')}
                  </Text>
                  <Text style={[T.numSm, { fontSize: 12 }]}>{fmtMoney(r.value, state.currency)}</Text>
                  <Text style={[T.meta, { fontSize: 10, width: 56, textAlign: 'right', color: r.pnlPct >= 0 ? C.greenBright : C.redBright }]}>
                    {fmtPct(r.pnlPct)}
                  </Text>
                </View>
              ))}
          </View>
        ) : null}
      </Card>

      {/* 시그널 */}
      <View style={{ marginTop: 18 }}>
        <SectionTitle
          label={`${t('engine.signals').toUpperCase()}${pendingSignals.length ? ` · ${t('engine.pending', { n: pendingSignals.length })}` : ''}`}
          right={pendingSignals.length > 1 ? t('common.executeAll') : undefined}
          onRight={executeAll}
        />
        {pendingSignals.length === 0 ? (
          <Card pad={16}>
            <Text style={[T.h3]}>{t('engine.noSignals')}</Text>
            <Text style={[T.bodySm, { marginTop: 6, lineHeight: 19 }]}>{t('engine.noSignalsBody')}</Text>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
              <Btn label={t('engine.runScan')} variant="green" small onPress={() => scan(true)} disabled={scanning} icon="pulse" />
              <Btn label={t('engine.scenarioLab')} variant="outline" small onPress={runSelected} icon="flask" />
            </View>
          </Card>
        ) : (
          <View style={{ gap: 8 }}>
            {pendingSignals.map((sig) => {
              const buy = sig.action.startsWith('BUY_') || sig.action.startsWith('ACCUMULATE_') || sig.action.startsWith('SEED_');
              const color = TRACK_COLORS[sig.track] ?? C.slate;
              return (
                <Card key={sig.id} pad={13} tone={buy ? 'green' : 'amber'}>
                  <Pressable
                    onPress={() => openDetail(sig.ticker)}
                    focusable={false}
                    accessibilityLabel={`${sig.ticker} detail`}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}
                  >
                    <View style={[styles.trackBar, { backgroundColor: color }]} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={[T.h3, { fontSize: 14 }]} numberOfLines={1}>
                        {t(signalTitleKey(sig.action), {
                          n: sig.step ?? 1,
                          target: sig.reasonParams?.targetPct ?? Math.round(state.tuning.takeProfitPct * 100),
                        })}
                      </Text>
                      <Text style={[T.meta, { fontSize: 10.5, marginTop: 3 }]} numberOfLines={1}>
                        {sig.ticker} · {t(TRACK_LABEL_KEY[sig.track] ?? sig.track)}
                        {sig.amount ? ` · ${fmtMoney(sig.amount, state.currency)}` : ''}
                        {sig.pnlPct !== undefined ? ` · ${fmtPct(sig.pnlPct)}` : ''}
                      </Text>
                    </View>
                    <Text style={[T.meta, { fontSize: 10, color: C.textFaint }]}>{fmtTimeAgo(sig.at, lang)}</Text>
                    <Icon name="chevronRight" size={13} color={C.textFaint} />
                  </Pressable>
                  {eventReason({ action: sig.action, reasonCode: sig.reasonCode, reasonParams: sig.reasonParams } as EngineEvent) ? (
                    <Text style={[T.meta, { fontSize: 10.5, lineHeight: 15, marginTop: 8 }]} numberOfLines={3}>
                      {eventReason({ action: sig.action, reasonCode: sig.reasonCode, reasonParams: sig.reasonParams } as EngineEvent)}
                    </Text>
                  ) : null}
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 }}>
                    <Btn
                      label={t('common.execute')}
                      variant={buy ? 'green' : 'amber'}
                      small
                      onPress={() => executeSignal(sig.id)}
                      style={{ flex: 1 }}
                    />
                    <Pressable
                      onPress={() => dismissSignal(sig.id)}
                      focusable={false}
                      accessibilityLabel={t('common.dismiss')}
                      style={styles.dismissBtn}
                    >
                      <Icon name="x" size={14} color={C.textSub} />
                    </Pressable>
                  </View>
                </Card>
              );
            })}
          </View>
        )}
        {executedToday.length ? (
          <Text style={[T.meta, { fontSize: 10.5, marginTop: 8 }]}>
            {t('engine.executedToday')} · {executedToday.length}
          </Text>
        ) : null}
      </View>

      {/* 자동 집행 */}
      <Card style={{ marginTop: 12 }} pad={14}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Icon name="pulse" size={16} color={state.autoExecute ? C.greenBright : C.textSub} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[T.h3, { fontSize: 13.5 }]}>{t('engine.autoExec')}</Text>
            <Text style={[T.meta, { fontSize: 10, marginTop: 2, lineHeight: 14 }]} numberOfLines={3}>
              {t('engine.autoExecNote')}
            </Text>
          </View>
          <Toggle value={state.autoExecute} onChange={setAutoExecute} label={t('engine.autoExec')} />
        </View>
      </Card>

      {/* 섹터 리더십 */}
      <View style={{ marginTop: 18 }}>
        <SectionTitle label={t('engine.sectorLeadership').toUpperCase()} />
        <Card pad={15}>
          {info ? (
            <>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={[styles.leaderBox, { borderColor: C.greenLine, backgroundColor: C.greenBg }]}>
                  <Text style={[T.micro, { fontSize: 8.5, color: C.greenBright }]}>{t('engine.leader')}</Text>
                  <Text style={[T.h3, { marginTop: 3 }]} numberOfLines={1}>
                    {info.leader ? sectorLabel(info.leader) : '—'}
                  </Text>
                  <Text style={[T.numSm, { fontSize: 13, color: C.greenBright, marginTop: 2 }]}>
                    {info.leader ? (info.sectorScores[info.leader] ?? 0).toFixed(1) : '—'}
                  </Text>
                </View>
                <View style={[styles.leaderBox, { borderColor: 'rgba(56,189,248,0.4)', backgroundColor: C.blueBg }]}>
                  <Text style={[T.micro, { fontSize: 8.5, color: C.blueBright }]}>{t('engine.runnerUp')}</Text>
                  <Text style={[T.h3, { marginTop: 3 }]} numberOfLines={1}>
                    {info.runnerUp ? sectorLabel(info.runnerUp) : '—'}
                  </Text>
                  <Text style={[T.numSm, { fontSize: 13, color: C.blueBright, marginTop: 2 }]}>
                    {info.runnerUp ? (info.sectorScores[info.runnerUp] ?? 0).toFixed(1) : '—'}
                  </Text>
                </View>
              </View>
              <View style={{ marginTop: 12 }}>
                <SectorBars scores={info.sectorScores} leader={info.leader} runnerUp={info.runnerUp} labelOf={sectorLabel} />
              </View>
              <Text style={[T.meta, { fontSize: 10, marginTop: 9 }]}>{t('engine.sectorScores')}</Text>
              <Divider style={{ marginVertical: 11 }} />
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
                <Icon name="flask" size={13} color={C.purple} />
                <Text style={[T.meta, { fontSize: 10.5, flex: 1 }]} numberOfLines={2}>
                  {t('engine.vaccinePool')} · {info.vaccinePool.length ? info.vaccinePool.join(' / ') : '—'}
                </Text>
              </View>
            </>
          ) : (
            <Text style={[T.bodySm]}>{t('engine.noLeaderboard')}</Text>
          )}
        </Card>
      </View>

      {/* 리더보드 */}
      <View style={{ marginTop: 18 }}>
        <SectionTitle label={t('engine.leaderboard').toUpperCase()} />
        <Card pad={0}>
          {info?.candidates.length ? (
            info.candidates.slice(0, 8).map((c, i) => (
              <View key={c.ticker}>
                {i > 0 ? <Divider style={{ marginLeft: 14 }} /> : null}
                <Pressable
                  onPress={() => openDetail(c.ticker)}
                  focusable={false}
                  accessibilityLabel={`${c.ticker} detail`}
                  style={styles.rankRow}
                >
                  <Text style={[T.numSm, { width: 22, fontSize: 12, color: i === 0 ? C.greenBright : C.textFaint }]}>{i + 1}</Text>
                  <View style={{ width: 68, flexShrink: 0 }}>
                    <Text style={[T.h3, { fontSize: 13.5 }]} numberOfLines={1}>
                      {c.ticker}
                    </Text>
                    <Text style={[T.meta, { fontSize: 8.5, marginTop: 1 }]} numberOfLines={1}>
                      {sectorLabel(c.sector)}
                    </Text>
                  </View>
                  <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                    <View style={styles.scoreLine}>
                      <Text style={[T.meta, { fontSize: 9 }]}>{t('engine.momentum')}</Text>
                      <Text style={[T.numSm, { fontSize: 12 }]}>{c.growthMomentumScore.toFixed(1)}</Text>
                    </View>
                    <View style={styles.scoreTrack}>
                      <View style={{ width: `${Math.min(100, c.growthMomentumScore)}%`, height: 4, backgroundColor: C.green, borderRadius: 2 }} />
                    </View>
                  </View>
                  <View style={{ alignItems: 'flex-end', width: 56 }}>
                    <Text style={[T.meta, { fontSize: 9 }]}>{t('engine.quality')}</Text>
                    <Text style={[T.numSm, { fontSize: 12, color: C.textSub }]}>{c.qualityScore.toFixed(0)}</Text>
                  </View>
                  {c.sectorBonus > 0 ? <Pill label={t('engine.bonus', { n: c.sectorBonus })} tone="green" size="xs" /> : null}
                  <Icon name="chevronRight" size={13} color={C.textFaint} />
                </Pressable>
              </View>
            ))
          ) : (
            <View style={{ padding: 15 }}>
              <Text style={[T.bodySm]}>{t('engine.noLeaderboard')}</Text>
            </View>
          )}
        </Card>
      </View>

      {/* 시나리오 랩 */}
      <View style={{ marginTop: 18 }}>
        <SectionTitle label={t('engine.scenarioLab').toUpperCase()} />
        <Card pad={15}>
          <Text style={[T.meta, { fontSize: 10.5, lineHeight: 15 }]}>{t('engine.scenarioBody')}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 11 }}>
            {SCENARIOS.map((k) => {
              const on = scenarioKind === k;
              return (
                <Pressable
                  key={k}
                  onPress={() => setScenarioKind(k)}
                  focusable={false}
                  style={[styles.chip, on && { backgroundColor: C.greenBg, borderColor: C.greenLine }]}
                >
                  <Text style={{ fontSize: 11, fontWeight: '700', color: on ? C.greenBright : C.textSub }}>{t(`scenario.${k}`)}</Text>
                </Pressable>
              );
            })}
          </View>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 11 }}>
            <Btn label={t('engine.run')} variant="green" small onPress={runSelected} icon="flask" />
            <Text style={[T.meta, { fontSize: 10, flex: 1, lineHeight: 14 }]} numberOfLines={2}>
              {t('engine.paperBook')} · {fmtMoney(nav, state.currency)}
            </Text>
          </View>

          {result ? (
            <View style={styles.resultBox}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text style={[T.h3, { fontSize: 13 }]}>{t(`scenario.${result.kind}`)}</Text>
                <Text style={[T.meta, { fontSize: 9.5 }]}>{t('engine.ruleLabel')}</Text>
              </View>
              {result.events.length === 0 ? (
                <Text style={[T.bodySm, { marginTop: 8, lineHeight: 18 }]}>{t('engine.resultEmpty')}</Text>
              ) : (
                result.events.slice(0, 4).map((e, i) => (
                  <View key={i} style={{ marginTop: i === 0 ? 8 : 7 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Pill label={e.track === 'PANDEMIC_VACCINE' ? t('track.vaccine') : e.track === 'CRASH_BOUNCE' ? t('track.bounce') : e.track === 'LONG_400X' ? t('track.long') : 'BTC'} tone={e.track === 'PANDEMIC_VACCINE' ? 'purple' : e.track === 'CRASH_BOUNCE' ? 'blue' : e.track === 'LONG_400X' ? 'green' : 'red'} size="xs" />
                      <Text style={[T.bodySm, { flex: 1, color: C.text }]} numberOfLines={1}>
                        {eventTitle(e)}
                      </Text>
                      {e.amount ? <Text style={[T.numSm, { fontSize: 12 }]}>{fmtMoney(e.amount, state.currency)}</Text> : null}
                    </View>
                    {eventReason(e) ? (
                      <Text style={[T.meta, { fontSize: 10, lineHeight: 14, marginTop: 2 }]} numberOfLines={2}>
                        {eventReason(e)}
                      </Text>
                    ) : null}
                  </View>
                ))
              )}
              <Divider style={{ marginVertical: 9 }} />
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={[T.meta, { fontSize: 10 }]}>
                  {t('engine.navAfter')} {fmtMoney(result.nav, state.currency)}
                </Text>
                <Text style={[T.meta, { fontSize: 10 }]}>
                  {t('engine.cashAfter')} {fmtMoney(result.cash, state.currency)}
                </Text>
              </View>
            </View>
          ) : null}
        </Card>
      </View>

      {/* 백테스트 */}
      <View style={{ marginTop: 18 }}>
        <SectionTitle label={t('engine.backtest').toUpperCase()} />
        <Card pad={15} tone="green">
          <Text style={[T.micro, { fontSize: 9, color: C.greenBright }]}>{t('engine.verified').toUpperCase()}</Text>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 11 }}>
            {BACKTESTS.map((b) => (
              <View key={b.key} style={styles.btBox}>
                <Text style={[T.meta, { fontSize: 9.5 }]} numberOfLines={1}>
                  {t(b.labelKey)}
                </Text>
                <Text style={[T.num, { marginTop: 3, color: C.greenBright, fontSize: 20 }]} numberOfLines={1}>
                  {b.cagrPct.toFixed(2)}%
                </Text>
                <Text style={[T.meta, { fontSize: 9, marginTop: 1 }]}>{t('engine.cagr')}</Text>
                <Text style={[T.meta, { fontSize: 9.5, marginTop: 6, color: C.redBright }]} numberOfLines={1}>
                  {t('engine.mdd')} {b.mddPct.toFixed(1)}%
                </Text>
                <Text style={[T.meta, { fontSize: 9, marginTop: 2 }]} numberOfLines={1}>
                  {krwBig(b.startKrw, lang)} → {krwBig(b.finalKrw, lang)}
                </Text>
              </View>
            ))}
          </View>
          <View style={{ marginTop: 14 }}>
            <Text style={[T.micro, { fontSize: 9, marginBottom: 6 }]}>{t('engine.annual').toUpperCase()}</Text>
            <AnnualBars data={ANNUAL_RETURNS.map((a) => ({ year: a.year, pct: a.pct }))} />
          </View>
          <Divider style={{ marginVertical: 12 }} />
          {BACKTESTS.map((b) => (
            <View key={b.key} style={{ marginBottom: 5 }}>
              <Text style={[T.meta, { fontSize: 10, lineHeight: 15 }]}>
                <Text style={{ color: C.text, fontWeight: '700' }}>{t(b.labelKey)}</Text> ·{' '}
                {t('engine.vsSpy', { cagr: b.spyCagrPct.toFixed(1), mdd: b.spyMddPct.toFixed(1) })}
                {b.dipBuys !== undefined
                  ? ` · ${t('engine.allinTrades', { buys: b.dipBuys, sells: b.dipSells ?? 0, btc: b.btcCycles ?? 0, pan: b.pandemicSells ?? 0 })}`
                  : ''}
              </Text>
            </View>
          ))}
          <Text style={[T.meta, { fontSize: 9.5, lineHeight: 14, marginTop: 8, color: C.textFaint }]}>{t('engine.disclaimerBacktest')}</Text>
        </Card>
      </View>

      <View style={{ marginTop: 14 }}>
        <InfoNote icon="flask" body={`${t('engine.vaccineWindow')} · ${t('engine.yearsSince', { n: yearsSinceLastPandemic().toFixed(1) })} · ${t('engine.vaccinePoolBody')}`} />
      </View>
    </ScrollView>
  );
}

function hhmmss(ts: number): string {
  const d = new Date(ts);
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 9,
  },
  btcYear: {
    flex: 1,
    minWidth: 0,
    borderWidth: 1,
    borderRadius: 9,
    paddingVertical: 7,
    alignItems: 'center',
  },
  trackBar: { width: 3, height: 30, borderRadius: 2 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  dismissBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: C.border,
  },
  leaderBox: { flex: 1, minWidth: 0, borderWidth: 1, borderRadius: S.radiusSm, padding: 11 },
  rankRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 9 },
  scoreLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  scoreTrack: { height: 4, borderRadius: 2, backgroundColor: C.surfaceAlt, overflow: 'hidden' },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: S.pill,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.surfaceAlt,
  },
  resultBox: {
    marginTop: 12,
    padding: 11,
    borderRadius: S.radiusSm,
    backgroundColor: C.bg,
    borderWidth: 1,
    borderColor: C.border,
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
});

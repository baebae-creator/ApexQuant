import React, { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { C, S, T } from '../theme';
import { useI18n } from '../i18n';
import { configFor, useStore } from '../store';
import { padBottomOf, useSafeInsets } from '../lib/insets';
import { fmtPct, fmtTimeAgo, fmtUsdPrice } from '../lib/format';
import { SECTOR_LABEL_KEY } from '../data/universe';
import { heatBg, heatBorder, sectorHeat } from '../lib/sectors';
import { Card, Pill } from './UI';
import { Icon } from './Icon';

/**
 * 미국 테마 히트맵 — 3×3 타일.
 * 색 = 구성 종목 평균 당일 등락(초록/빨강 농도), 오른쪽 위 #n = 엔진과 같은 RS 순위.
 * 타일을 누르면 그 섹터 구성 종목 시트가 열리고, 종목을 누르면 종목 상세로 이어진다.
 */
export function SectorHeatmap() {
  const { state, market, openDetail, refreshQuotes, marketLoading } = useStore();
  const { t, lang } = useI18n();
  const insets = useSafeInsets();
  const { height: winH } = useWindowDimensions();
  const [open, setOpen] = useState<string | null>(null);

  const rows = useMemo(() => sectorHeat(market, configFor(state)), [market, state]);
  const labelOf = (s: string) => t(SECTOR_LABEL_KEY[s] ?? s);
  const active = open ? rows.find((r) => r.sector === open) ?? null : null;

  const openMember = (ticker: string) => {
    setOpen(null);
    // 시트가 닫힌 뒤 상세 시트를 연다(모달 두 장이 겹치지 않게).
    setTimeout(() => openDetail(ticker), 240);
  };

  return (
    <>
      <Card style={{ marginTop: 10 }} pad={15}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, flexShrink: 1 }}>
            <Icon name="grid" size={14} color={C.greenBright} />
            <Text style={[T.micro]} numberOfLines={1}>
              {t('heat.title')}
            </Text>
          </View>
          <Pressable onPress={refreshQuotes} focusable={false} hitSlop={8} accessibilityLabel={t('home.refreshQuotes')}>
            <Text style={[T.meta, { fontSize: 9.5, color: C.textFaint }]} numberOfLines={1}>
              {market ? fmtTimeAgo(market.fetchedAt, lang) : t('common.loading')}
            </Text>
          </Pressable>
        </View>

        <View style={styles.grid}>
          {rows.map((r) => {
            const chg = r.changePct;
            return (
              <Pressable
                key={r.sector}
                onPress={() => setOpen(r.sector)}
                focusable={false}
                accessibilityLabel={`${labelOf(r.sector)} heatmap`}
                style={({ pressed }) => [
                  styles.tile,
                  {
                    backgroundColor: heatBg(chg),
                    borderColor: r.rank === 1 ? C.greenLine : heatBorder(chg),
                    opacity: pressed ? 0.82 : 1,
                  },
                ]}
              >
                <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 3 }}>
                  <Text style={[T.meta, { fontSize: 9, lineHeight: 12, color: C.textSub, flexShrink: 1 }]} numberOfLines={1}>
                    {labelOf(r.sector)}
                  </Text>
                  <Text style={[T.meta, { fontSize: 8.5, color: r.rank === 1 ? C.greenBright : C.textFaint }]} numberOfLines={1}>
                    {t('heat.rank', { n: r.rank })}
                  </Text>
                </View>
                <Text
                  style={[T.numSm, { fontSize: 13.5, marginTop: 3, color: chg >= 0 ? C.greenBright : C.redBright }]}
                  numberOfLines={1}
                >
                  {fmtPct(chg, 1)}
                </Text>
                <Text style={[T.meta, { fontSize: 8.5, marginTop: 1, color: C.textFaint }]} numberOfLines={1}>
                  RS {r.score.toFixed(0)}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={[T.meta, { fontSize: 9, lineHeight: 13, marginTop: 10, color: C.textFaint }]} numberOfLines={2}>
          {t('heat.caption')}
        </Text>
      </Card>

      <Modal transparent visible={!!active} animationType="slide" onRequestClose={() => setOpen(null)}>
        <View style={styles.backdrop}>
          <Pressable style={{ flex: 1 }} onPress={() => setOpen(null)} focusable={false} accessibilityLabel={t('heat.close')} />
          <View style={[styles.sheet, { maxHeight: Math.max(300, winH - insets.top - 80), paddingBottom: padBottomOf(insets.bottom) }]}>
            <View style={styles.grabber} />
            {active ? (
              <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 12 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Text style={[T.h2, { flexShrink: 1 }]} numberOfLines={1}>
                    {t('heat.sheetTitle', { sector: labelOf(active.sector) })}
                  </Text>
                  <Pill label={t('heat.rank', { n: active.rank })} tone={active.rank === 1 ? 'green' : 'neutral'} size="xs" />
                  <View style={{ flex: 1 }} />
                  <Pressable
                    onPress={() => setOpen(null)}
                    focusable={false}
                    accessibilityLabel={t('heat.close')}
                    style={styles.closeBtn}
                  >
                    <Icon name="x" size={14} color={C.textSub} />
                  </Pressable>
                </View>
                <Text style={[T.meta, { fontSize: 10.5, marginTop: 4 }]} numberOfLines={1}>
                  {t('heat.sheetBody', {
                    rank: active.rank,
                    score: active.score.toFixed(1),
                    change: fmtPct(active.changePct, 1),
                  })}
                </Text>

                <View style={{ marginTop: 12, gap: 6 }}>
                  {active.leaders.map((m) => {
                    const up = m.changePct >= 0;
                    return (
                      <Pressable
                        key={m.ticker}
                        onPress={() => openMember(m.ticker)}
                        focusable={false}
                        accessibilityLabel={`${m.ticker} detail`}
                        style={({ pressed }) => [styles.memberRow, { opacity: pressed ? 0.8 : 1 }]}
                      >
                        <View style={{ width: 62, flexShrink: 0 }}>
                          <Text style={[T.h3, { fontSize: 13.5 }]} numberOfLines={1}>
                            {m.ticker}
                          </Text>
                          <Text style={[T.meta, { fontSize: 9, marginTop: 1 }]} numberOfLines={1}>
                            {m.name}
                          </Text>
                        </View>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={[T.meta, { fontSize: 9, color: C.textFaint }]} numberOfLines={1}>
                            {t('heat.rs3m')}
                          </Text>
                          <Text style={[T.numSm, { fontSize: 12, color: m.rs3m >= 0 ? C.greenBright : C.redBright }]} numberOfLines={1}>
                            {fmtPct(m.rs3m, 1)}
                          </Text>
                        </View>
                        <View style={{ alignItems: 'flex-end', width: 74 }}>
                          <Text style={[T.numSm, { fontSize: 13 }]} numberOfLines={1}>
                            {fmtUsdPrice(m.price)}
                          </Text>
                          <Text style={[T.meta, { fontSize: 9.5, color: up ? C.greenBright : C.redBright }]} numberOfLines={1}>
                            {fmtPct(m.changePct, 1)}
                          </Text>
                        </View>
                        <Icon name="chevronRight" size={13} color={C.textFaint} />
                      </Pressable>
                    );
                  })}
                </View>
                <Text style={[T.meta, { fontSize: 9, marginTop: 10, color: C.textFaint }]} numberOfLines={1}>
                  {t('heat.members', { n: active.memberCount })}
                </Text>
              </ScrollView>
            ) : null}
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 12 },
  tile: {
    flexBasis: '31%',
    flexGrow: 0,
    minHeight: 66,
    borderWidth: 1,
    borderRadius: S.radiusSm,
    paddingHorizontal: 8,
    paddingVertical: 8,
    justifyContent: 'space-between',
  },
  backdrop: { flex: 1, backgroundColor: C.scrim, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: C.surface,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderTopWidth: 1,
    borderColor: C.border,
    paddingHorizontal: S.screenX,
    paddingTop: 10,
  },
  grabber: { alignSelf: 'center', width: 38, height: 4, borderRadius: 2, backgroundColor: C.surfaceHi, marginBottom: 12 },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: C.surfaceAlt,
    borderWidth: 1,
    borderColor: C.border,
  },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: S.radiusSm,
    backgroundColor: C.surfaceAlt,
    borderWidth: 1,
    borderColor: C.border,
  },
});

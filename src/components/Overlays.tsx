import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { C, FONT, S, T } from '../theme';
import { fmtMoney } from '../lib/format';
import { hasTranslation, useI18n } from '../i18n';
import { useStore } from '../store';
import { padBottomOf, useSafeInsets } from '../lib/insets';
import { queuePosition, queueSummary } from '../lib/orderQueue';
import { Btn, Divider, Pill } from './UI';
import { Icon } from './Icon';

/**
 * 실계좌 주문 확인 시트 — 2026-12-17 주문 큐 개편.
 *
 * · 확인이 필요한 주문은 **큐**에 순서대로 쌓이고, 시트는 맨 앞 1건만 보여 준다
 *   (`주문 확인 3 / 14`). 예전에는 단건 상태라 마지막 1건만 남고 나머지가 사라졌다.
 * · ① 보내기 ② 건너뛰기 ③ 남은 N건 모두 전송.
 * · 건너뛰기·닫기는 모의 계좌도 증권사도 건드리지 않는다(전송 성공 뒤에만 반영).
 * · 모의 계좌 주문은 이 창을 거치지 않는다.
 */
export function OrderConfirmModal() {
  const {
    pendingOrders,
    pendingOrder,
    confirmPendingOrder,
    skipPendingOrder,
    confirmAllPendingOrders,
    cancelPendingOrders,
    state,
  } = useStore();
  const { t } = useI18n();
  const insets = useSafeInsets();
  const intent = pendingOrder?.intent;
  const live = !!intent && intent.broker.endsWith('_LIVE');
  const summary = queueSummary(pendingOrders);
  const pos = queuePosition(pendingOrders, pendingOrder?.id);
  const restItems = pendingOrders.slice(1);
  const rest = restItems.length;
  const restNotional = queueSummary(restItems).notional;

  return (
    <Modal transparent visible={!!intent} animationType="fade" onRequestClose={cancelPendingOrders}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, { paddingBottom: padBottomOf(insets.bottom) + 14 }]}>
          <View style={styles.grabber} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
            <View style={[styles.alertIcon, { backgroundColor: live ? C.redBg : C.amberBg }]}>
              <Icon name={live ? 'alert' : 'plug'} size={18} color={live ? C.redBright : C.amberBright} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[T.h2]}>{t('order.queueTitle', { i: pos, n: summary.count })}</Text>
              <Text style={[T.meta, { marginTop: 3 }]}>
                {intent ? `${intent.broker.replace('_', ' ')} · ${live ? t('broker.live') : t('broker.paper')}` : ''}
              </Text>
            </View>
            <Pill label={live ? t('broker.live') : t('broker.paper')} tone={live ? 'red' : 'amber'} />
          </View>

          {/* 큐 진행 막대 — 지금 몇 번째인지 한눈에 */}
          <View style={styles.progressTrack}>
            <View
              style={[
                styles.progressFill,
                { width: `${summary.count > 1 ? (pos / summary.count) * 100 : 100}%` },
              ]}
            />
          </View>
          <Text style={[T.meta, { fontSize: 10, marginTop: 5 }]} numberOfLines={1}>
            {t('order.remaining', { n: rest, amount: fmtMoney(restNotional, state.currency) })}
          </Text>

          {rest > 4 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={{ marginTop: 8 }}
              contentContainerStyle={{ gap: 5, paddingRight: 14 }}
            >
              {restItems.slice(0, 12).map((q) => (
                <Pill
                  key={q.id}
                  label={`${q.intent.side === 'BUY' ? 'B' : 'S'} ${q.intent.ticker}`}
                  tone={q.intent.side === 'BUY' ? 'green' : 'red'}
                  size="xs"
                />
              ))}
              {rest > 12 ? <Pill label={`+${rest - 12}`} tone="outline" size="xs" /> : null}
            </ScrollView>
          ) : null}

          <View style={{ marginTop: 14 }}>
            <View style={styles.row}>
              <Text style={[T.meta]}>{t('signal.amount')}</Text>
              <Text style={[T.num, { color: C.text }]}>
                {intent ? fmtMoney(intent.notionalAmount, state.currency) : '—'}
              </Text>
            </View>
            <Divider style={{ marginVertical: 10 }} />
            <View style={styles.row}>
              <Text style={[T.meta]}>{t('broker.order')}</Text>
              <Text style={[T.body, { color: C.text }]} numberOfLines={1}>
                {intent ? `${intent.side} ${intent.ticker}` : '—'}
              </Text>
            </View>
            <View style={styles.row}>
              <Text style={[T.meta]}>{t('home.track')}</Text>
              <Text style={[T.bodySm, { color: C.textSub }]}>{intent?.track ?? '—'}</Text>
            </View>
            <View style={styles.row}>
              <Text style={[T.meta]}>{t('broker.reason')}</Text>
              <Text style={[T.meta, { color: C.textSub, flex: 1, textAlign: 'right' }]} numberOfLines={1}>
                {intent?.reason ?? ''}
              </Text>
            </View>
          </View>

          <Text style={[T.meta, { fontSize: 10, lineHeight: 15, marginTop: 10 }]}>{t('order.consistencyNote')}</Text>
          <Text style={[T.meta, { fontSize: 10.5, lineHeight: 16, marginTop: 4 }]}>{t('disclaimer.short')}</Text>

          <View style={{ flexDirection: 'row', gap: 8, marginTop: 14 }}>
            <Btn label={t('order.skip')} variant="outline" onPress={skipPendingOrder} style={{ flex: 1 }} />
            <Btn
              label={t('broker.send')}
              variant={live ? 'danger' : 'green'}
              onPress={confirmPendingOrder}
              style={{ flex: 1.3 }}
            />
          </View>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
            {rest > 0 ? (
              <Btn
                label={t('order.sendAll', { n: summary.count })}
                variant="outline"
                small
                onPress={confirmAllPendingOrders}
                style={{ flex: 1 }}
              />
            ) : (
              <View style={{ flex: 1 }} />
            )}
            <Pressable
              onPress={cancelPendingOrders}
              focusable={false}
              accessibilityLabel={t('order.close')}
              style={styles.closeBtn}
            >
              <Icon name="x" size={14} color={C.textSub} />
              <Text style={[T.meta, { fontSize: 10.5, color: C.textSub }]}>{t('order.close')}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

export function Toast() {
  const { toast } = useStore();
  const { t, lang } = useI18n();
  if (!toast) return null;
  const text = hasTranslation(lang, toast) ? t(toast) : toast;
  return (
    <View pointerEvents="none" style={styles.toastWrap}>
      <View style={styles.toast}>
        <Icon name="check" size={13} color={C.greenBright} strokeWidth={2.6} />
        <Text style={styles.toastText} numberOfLines={2}>
          {text}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: C.scrim, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: C.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderColor: C.borderStrong,
    paddingTop: 8,
    paddingHorizontal: S.screenX,
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
  },
  grabber: { width: 38, height: 4, borderRadius: 2, backgroundColor: C.surfaceHi, alignSelf: 'center', marginBottom: 12 },
  alertIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: 4 },
  progressTrack: {
    height: 4,
    borderRadius: 2,
    backgroundColor: C.surfaceHi,
    marginTop: 12,
    overflow: 'hidden',
  },
  progressFill: { height: 4, borderRadius: 2, backgroundColor: C.green },
  closeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: S.pill,
    paddingVertical: 8,
  },
  toastWrap: { position: 'absolute', left: 0, right: 0, bottom: 92, alignItems: 'center', paddingHorizontal: 20 },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(19,24,34,0.98)',
    borderWidth: 1,
    borderColor: C.borderStrong,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 9,
    maxWidth: '100%',
  },
  toastText: { fontSize: 12, fontWeight: '600', color: C.text, flexShrink: 1 },
});

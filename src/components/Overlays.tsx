import React from 'react';
import { Modal, StyleSheet, Text, View } from 'react-native';
import { C, FONT, S, T } from '../theme';
import { fmtMoney } from '../lib/format';
import { hasTranslation, useI18n } from '../i18n';
import { useStore } from '../store';
import { padBottomOf, useSafeInsets } from '../lib/insets';
import { Btn, Divider, Pill } from './UI';
import { Icon } from './Icon';

/** 실계좌 주문 직전 확인. 모의 계좌 주문은 이 창을 거치지 않는다. */
export function OrderConfirmModal() {
  const { pendingOrder, confirmPendingOrder, cancelPendingOrder, state } = useStore();
  const { t } = useI18n();
  const insets = useSafeInsets();
  const intent = pendingOrder?.intent;
  const live = intent?.broker.endsWith('_LIVE');
  return (
    <Modal transparent visible={!!intent} animationType="fade" onRequestClose={cancelPendingOrder}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, { paddingBottom: padBottomOf(insets.bottom) + 14 }]}>
          <View style={styles.grabber} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
            <View style={[styles.alertIcon, { backgroundColor: live ? C.redBg : C.amberBg }]}>
              <Icon name={live ? 'alert' : 'plug'} size={18} color={live ? C.redBright : C.amberBright} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[T.h2]}>{t('broker.confirmTitle')}</Text>
              <Text style={[T.meta, { marginTop: 3 }]}>
                {intent ? `${intent.broker.replace('_', ' ')} · ${live ? t('broker.live') : t('broker.paper')}` : ''}
              </Text>
            </View>
            <Pill label={live ? t('broker.live') : t('broker.paper')} tone={live ? 'red' : 'amber'} />
          </View>

          <View style={{ marginTop: 16 }}>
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

          <Text style={[T.meta, { fontSize: 10.5, lineHeight: 16, marginTop: 14 }]}>{t('disclaimer.short')}</Text>

          <View style={{ flexDirection: 'row', gap: 8, marginTop: 16 }}>
            <Btn label={t('common.cancel')} variant="outline" onPress={cancelPendingOrder} style={{ flex: 1 }} />
            <Btn label={t('broker.send')} variant={live ? 'danger' : 'green'} onPress={confirmPendingOrder} style={{ flex: 1.3 }} />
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

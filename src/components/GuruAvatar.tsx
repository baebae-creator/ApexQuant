import React from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { C } from '../theme';
import { guruPhoto } from '../data/guruPhotos';
import type { GuruKind } from '../data/gurus';
import { Icon, type IconName } from './Icon';

/** 사진이 없는 구루의 이니셜 색 — id 해시로 고정(새로고침해도 같은 색). */
const TONES = ['#2F6F5B', '#3B5C8A', '#7A4E86', '#8A5A2B', '#4B6E3A', '#6A4B8A', '#2E6D7A', '#7A3B4E'];

function toneOf(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i += 1) h = (h * 31 + id.charCodeAt(i)) % 9973;
  return TONES[h % TONES.length];
}

function initialsOf(name: { en: string; ko: string }, lang: string): string {
  const label = lang === 'ko' ? name.ko : name.en;
  const parts = label.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
  return label.slice(0, 2).toUpperCase();
}

const KIND_ICON: Partial<Record<GuruKind, IconName>> = {
  CONSENSUS: 'layers',
  INSIDER: 'eye',
  ACTIVIST: 'alert',
  '13F': 'target',
};

/**
 * 구루 얼굴 사진 — 원형. 구루픽(gurufollow)과 같은 실사 사진을 쓰고,
 * 사진이 없는 펀드·기관·합성 모드는 이니셜(또는 종류 아이콘) 원형으로 폴백한다.
 */
export function GuruAvatar({
  id,
  name,
  kind = '13F',
  lang = 'ko',
  size = 44,
  ring = false,
}: {
  id: string;
  name: { en: string; ko: string };
  kind?: GuruKind;
  lang?: string;
  size?: number;
  ring?: boolean;
}) {
  const photo = guruPhoto(id);
  const synthetic = id === 'consensus' || id === 'activist' || id === 'insider';
  const border = ring ? { borderWidth: 2, borderColor: C.greenLine } : { borderWidth: 1, borderColor: C.border };

  if (photo) {
    return (
      <Image
        source={photo}
        style={[{ width: size, height: size, borderRadius: size / 2 }, border]}
        accessibilityLabel={`${name.ko} 사진`}
      />
    );
  }

  return (
    <View
      style={[
        styles.fallback,
        border,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: synthetic ? C.surfaceHi : toneOf(id) },
      ]}
      accessibilityLabel={name.ko}
    >
      {synthetic ? (
        <Icon name={KIND_ICON[kind] ?? 'target'} size={size * 0.44} color={C.text} strokeWidth={1.9} />
      ) : (
        <Text style={{ color: '#F5F7FA', fontWeight: '800', fontSize: size * 0.34, letterSpacing: 0.2 }}>
          {initialsOf(name, lang)}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fallback: { alignItems: 'center', justifyContent: 'center' },
});

/**
 * 증권사 API 키 보관 — 이 기기의 암호화 보안 저장소(expo-secure-store).
 * 웹(검수용)에서는 SecureStore 가 없어 localStorage 로 대체하되, 앱 번들에는
 * 키를 넣지 않는다. 키는 AsyncStorage·서버로 절대 가지 않는다.
 */
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

export interface BrokerKeys {
  alpacaKeyId: string;
  alpacaSecret: string;
  kisAppKey: string;
  kisAppSecret: string;
  kisAccountNo: string;
  kisProductCode: string;
}

export const EMPTY_KEYS: BrokerKeys = {
  alpacaKeyId: '',
  alpacaSecret: '',
  kisAppKey: '',
  kisAppSecret: '',
  kisAccountNo: '',
  kisProductCode: '01',
};

const NAMES: Record<keyof BrokerKeys, string> = {
  alpacaKeyId: 'aq.alpaca.keyId',
  alpacaSecret: 'aq.alpaca.secret',
  kisAppKey: 'aq.kis.appKey',
  kisAppSecret: 'aq.kis.appSecret',
  kisAccountNo: 'aq.kis.accountNo',
  kisProductCode: 'aq.kis.productCode',
};

function webStore(): Storage | null {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    // 접근 차단
  }
  return null;
}

export async function loadKeys(): Promise<BrokerKeys> {
  const out: BrokerKeys = { ...EMPTY_KEYS };
  for (const key of Object.keys(NAMES) as (keyof BrokerKeys)[]) {
    try {
      if (Platform.OS === 'web') {
        out[key] = webStore()?.getItem(NAMES[key]) ?? '';
      } else {
        out[key] = (await SecureStore.getItemAsync(NAMES[key])) ?? '';
      }
    } catch {
      out[key] = '';
    }
  }
  return out;
}

export async function saveKey(key: keyof BrokerKeys, value: string): Promise<boolean> {
  try {
    if (Platform.OS === 'web') {
      if (!value) webStore()?.removeItem(NAMES[key]);
      else webStore()?.setItem(NAMES[key], value);
      return true;
    }
    if (!value) await SecureStore.deleteItemAsync(NAMES[key]);
    else await SecureStore.setItemAsync(NAMES[key], value, { keychainAccessible: SecureStore.WHEN_UNLOCKED });
    return true;
  } catch {
    return false;
  }
}

export async function saveKeys(keys: BrokerKeys): Promise<boolean> {
  let ok = true;
  for (const key of Object.keys(NAMES) as (keyof BrokerKeys)[]) {
    ok = (await saveKey(key, keys[key])) && ok;
  }
  return ok;
}

export async function clearKeys(): Promise<void> {
  for (const key of Object.keys(NAMES) as (keyof BrokerKeys)[]) {
    await saveKey(key, '');
  }
}

/** 화면에 보여 줄 때만 쓰는 마스킹. 저장소에는 원문이 남는다. */
export function mask(v: string): string {
  if (!v) return '';
  if (v.length <= 6) return '••••';
  return `${v.slice(0, 3)}••••${v.slice(-3)}`;
}

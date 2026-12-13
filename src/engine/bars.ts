/** 일봉(분할·배당 조정). 날짜는 뉴욕 기준 YYYY-MM-DD. */
export interface Bars {
  dates: string[];
  open: number[];
  high: number[];
  low: number[];
  close: number[];
}

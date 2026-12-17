/** 얇은 선 아이콘 — 외부 아이콘 팩 없이 react-native-svg 로 그린다. */
import React from 'react';
import Svg, { Circle, Line, Path, Polyline, Rect } from 'react-native-svg';

export type IconName =
  | 'home'
  | 'pulse'
  | 'link'
  | 'sliders'
  | 'crown'
  | 'refresh'
  | 'chevronRight'
  | 'chevronDown'
  | 'check'
  | 'x'
  | 'lock'
  | 'shield'
  | 'info'
  | 'alert'
  | 'arrowUp'
  | 'arrowDown'
  | 'bitcoin'
  | 'layers'
  | 'droplet'
  | 'eye'
  | 'eyeOff'
  | 'plug'
  | 'search'
  | 'grid'
  | 'target'
  | 'minus'
  | 'plus'
  | 'flask';

export function Icon({
  name,
  size = 20,
  color = '#F5F7FA',
  strokeWidth = 1.9,
}: {
  name: IconName;
  size?: number;
  color?: string;
  strokeWidth?: number;
}) {
  const p = { stroke: color, strokeWidth, fill: 'none', strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  const body = (() => {
    switch (name) {
      case 'home':
        return <Path d="M4 10.5 12 4l8 6.5V20h-5v-6H9v6H4z" {...p} />;
      case 'pulse':
        return <Polyline points="2,13 6,13 8.5,6 12,19 14.5,11 17,13 22,13" {...p} />;
      case 'link':
        return (
          <>
            <Path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.2 1.2" {...p} />
            <Path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.2-1.2" {...p} />
          </>
        );
      case 'sliders':
        return (
          <>
            <Line x1="4" y1="7" x2="20" y2="7" {...p} />
            <Line x1="4" y1="12" x2="20" y2="12" {...p} />
            <Line x1="4" y1="17" x2="20" y2="17" {...p} />
            <Circle cx="9" cy="7" r="2" fill="#0B0E14" stroke={color} strokeWidth={strokeWidth} />
            <Circle cx="15" cy="12" r="2" fill="#0B0E14" stroke={color} strokeWidth={strokeWidth} />
            <Circle cx="7" cy="17" r="2" fill="#0B0E14" stroke={color} strokeWidth={strokeWidth} />
          </>
        );
      case 'crown':
        return <Path d="M3 17h18l-1.5-9-4.5 4L12 5l-3 7-4.5-4z" {...p} />;
      case 'refresh':
        return (
          <>
            <Path d="M20 12a8 8 0 1 1-2.3-5.6" {...p} />
            <Polyline points="20,3 20,8 15,8" {...p} />
          </>
        );
      case 'chevronRight':
        return <Polyline points="9,5 16,12 9,19" {...p} />;
      case 'chevronDown':
        return <Polyline points="5,9 12,16 19,9" {...p} />;
      case 'check':
        return <Polyline points="4,12 9.5,17.5 20,6.5" {...p} />;
      case 'x':
        return (
          <>
            <Line x1="6" y1="6" x2="18" y2="18" {...p} />
            <Line x1="18" y1="6" x2="6" y2="18" {...p} />
          </>
        );
      case 'lock':
        return (
          <>
            <Rect x="5" y="10" width="14" height="10" rx="2.5" {...p} />
            <Path d="M8 10V7.5a4 4 0 0 1 8 0V10" {...p} />
          </>
        );
      case 'shield':
        return <Path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z" {...p} />;
      case 'info':
        return (
          <>
            <Circle cx="12" cy="12" r="8.5" {...p} />
            <Line x1="12" y1="11" x2="12" y2="16" {...p} />
            <Circle cx="12" cy="8" r="0.9" fill={color} />
          </>
        );
      case 'alert':
        return (
          <>
            <Path d="M12 3.5 21 19H3z" {...p} />
            <Line x1="12" y1="9.5" x2="12" y2="14" {...p} />
            <Circle cx="12" cy="16.6" r="0.9" fill={color} />
          </>
        );
      case 'arrowUp':
        return (
          <>
            <Line x1="12" y1="19" x2="12" y2="5" {...p} />
            <Polyline points="6,11 12,5 18,11" {...p} />
          </>
        );
      case 'arrowDown':
        return (
          <>
            <Line x1="12" y1="5" x2="12" y2="19" {...p} />
            <Polyline points="6,13 12,19 18,13" {...p} />
          </>
        );
      case 'bitcoin':
        return (
          <>
            <Circle cx="12" cy="12" r="8.5" {...p} />
            <Path d="M9.5 8h3.2a2.2 2.2 0 0 1 0 4.4H9.5zm0 4.4h3.6a2.3 2.3 0 0 1 0 4.6H9.5z" {...p} />
            <Line x1="11" y1="6.5" x2="11" y2="8" {...p} />
            <Line x1="11" y1="17" x2="11" y2="18.5" {...p} />
          </>
        );
      case 'layers':
        return (
          <>
            <Path d="M12 3 3 8l9 5 9-5z" {...p} />
            <Polyline points="3,13 12,18 21,13" {...p} />
          </>
        );
      case 'droplet':
        return <Path d="M12 3s6 6.5 6 10.5a6 6 0 0 1-12 0C6 9.5 12 3 12 3z" {...p} />;
      case 'eye':
        return (
          <>
            <Path d="M2.5 12S6 6.5 12 6.5 21.5 12 21.5 12 18 17.5 12 17.5 2.5 12 2.5 12z" {...p} />
            <Circle cx="12" cy="12" r="2.6" {...p} />
          </>
        );
      case 'eyeOff':
        return (
          <>
            <Path d="M4 5l16 14" {...p} />
            <Path d="M2.5 12S6 6.5 12 6.5c1.6 0 3 .5 4.3 1.3M21.5 12S18 17.5 12 17.5c-1.5 0-2.9-.5-4.1-1.2" {...p} />
          </>
        );
      case 'plug':
        return (
          <>
            <Path d="M9 3v5M15 3v5" {...p} />
            <Path d="M6 8h12v3a6 6 0 0 1-12 0z" {...p} />
            <Line x1="12" y1="17" x2="12" y2="21" {...p} />
          </>
        );
      case 'search':
        return (
          <>
            <Circle cx="11" cy="11" r="6.5" {...p} />
            <Line x1="16" y1="16" x2="21" y2="21" {...p} />
          </>
        );
      case 'grid':
        return (
          <>
            <Rect x="3.5" y="3.5" width="7" height="7" rx="1.6" {...p} />
            <Rect x="13.5" y="3.5" width="7" height="7" rx="1.6" {...p} />
            <Rect x="3.5" y="13.5" width="7" height="7" rx="1.6" {...p} />
            <Rect x="13.5" y="13.5" width="7" height="7" rx="1.6" {...p} />
          </>
        );
      case 'target':
        return (
          <>
            <Circle cx="12" cy="12" r="8" {...p} />
            <Circle cx="12" cy="12" r="3.4" {...p} />
            <Line x1="12" y1="2" x2="12" y2="5" {...p} />
            <Line x1="12" y1="19" x2="12" y2="22" {...p} />
            <Line x1="2" y1="12" x2="5" y2="12" {...p} />
            <Line x1="19" y1="12" x2="22" y2="12" {...p} />
          </>
        );
      case 'minus':
        return <Line x1="5" y1="12" x2="19" y2="12" {...p} />;
      case 'plus':
        return (
          <>
            <Line x1="5" y1="12" x2="19" y2="12" {...p} />
            <Line x1="12" y1="5" x2="12" y2="19" {...p} />
          </>
        );
      case 'flask':
        return (
          <>
            <Path d="M9 3h6M10 3v6l-5.5 8.5A2.4 2.4 0 0 0 6.6 21h10.8a2.4 2.4 0 0 0 2.1-3.5L14 9V3" {...p} />
            <Line x1="7.5" y1="15" x2="16.5" y2="15" {...p} />
          </>
        );
    }
  })();
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {body}
    </Svg>
  );
}

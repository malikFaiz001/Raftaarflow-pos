// src/components/AnnouncementMarquee.jsx
import React, { useEffect, useRef, useState, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Animated,
  Easing,
  Dimensions,
} from 'react-native';
import { useTheme } from '../theme/ThemeContext';

const DEFAULT_ANNOUNCEMENTS = [
  { icon: '✨', text: 'Raftar Flow POS · Live Register 01' },
  { icon: '⚡', text: 'Fast Thermal Billing & Real-Time Stock Sync' },
  { icon: '🇵🇰', text: 'Currency: PKR (Rs.)' },
  { icon: '🛡️', text: 'Multi-Tenant Offline-Ready Data Protection' },
];

export default function AnnouncementMarquee({
  items = DEFAULT_ANNOUNCEMENTS,
  speed = 40, // pixels per second
  testID = 'announcement-marquee',
}) {
  const { isDark } = useTheme();
  const screenWidth = Dimensions.get('window').width;
  const [contentWidth, setContentWidth] = useState(0);
  const animatedValue = useRef(new Animated.Value(0)).current;

  // Render a single strip of announcement items with dot separators
  const renderItemSequence = useMemo(() => {
    return items.map((item, idx) => (
      <View key={`item-${idx}`} style={styles.itemWrapper}>
        {!!item.icon && <Text style={styles.itemIcon}>{item.icon}</Text>}
        <Text
          style={[
            styles.itemText,
            { color: isDark ? '#E2E8F0' : '#0F2942' },
          ]}
        >
          {item.text}
        </Text>
        <Text style={[styles.dotDivider, { color: isDark ? '#475569' : '#94A3B8' }]}>
          •
        </Text>
      </View>
    ));
  }, [items, isDark]);

  useEffect(() => {
    // If not measured yet, do not start animation loop
    if (contentWidth <= 0) return;

    // Shift by contentWidth over duration based on speed
    const duration = Math.max(8000, (contentWidth / speed) * 1000);

    animatedValue.setValue(0);
    const marqueeAnimation = Animated.loop(
      Animated.timing(animatedValue, {
        toValue: -contentWidth,
        duration,
        easing: Easing.linear,
        useNativeDriver: true,
      })
    );

    marqueeAnimation.start();

    return () => {
      marqueeAnimation.stop();
    };
  }, [contentWidth, speed, animatedValue]);

  return (
    <View
      testID={testID}
      accessibilityRole="banner"
      accessibilityLabel="System Announcements Marquee"
      style={[
        styles.container,
        {
          backgroundColor: isDark ? '#112031' : '#FFFFFF',
          borderBottomColor: isDark ? '#1E293B' : '#E2E8F0',
        },
      ]}
    >
      <Animated.View
        style={[
          styles.marqueeTrack,
          {
            transform: [{ translateX: animatedValue }],
          },
        ]}
      >
        {/* Track 1: Measured reference track */}
        <View
          style={styles.contentRow}
          onLayout={(e) => {
            const w = e.nativeEvent.layout.width;
            if (w > 0 && Math.abs(w - contentWidth) > 1) {
              setContentWidth(w);
            }
          }}
        >
          {renderItemSequence}
        </View>

        {/* Track 2: Seamless duplicate following track 1 */}
        <View style={styles.contentRow}>
          {renderItemSequence}
        </View>

        {/* Track 3: Extra safety buffer for ultra-wide screens/tablets */}
        <View style={styles.contentRow}>
          {renderItemSequence}
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    height: 32,
    width: '100%',
    overflow: 'hidden',
    borderBottomWidth: 1,
    justifyContent: 'center',
  },
  marqueeTrack: {
    flexDirection: 'row',
    alignItems: 'center',
    width: 9999, // Large enough to prevent flex shrinking
  },
  contentRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  itemWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
  },
  itemIcon: {
    fontSize: 12,
    marginRight: 6,
  },
  itemText: {
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.2,
  },
  dotDivider: {
    fontSize: 12,
    marginLeft: 14,
    fontWeight: '800',
  },
});

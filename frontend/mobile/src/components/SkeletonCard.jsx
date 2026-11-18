// src/components/SkeletonCard.jsx
import React, { useEffect, useRef } from 'react';
import { View, StyleSheet, Animated } from 'react-native';
import { useTheme } from '../theme/ThemeContext';

/**
 * Shimmering skeleton placeholder component for smooth loading states
 * in Register product grid, Inventory KPI cards, and lists.
 */
export default function SkeletonCard({ type = 'product', style }) {
  const { colors, resolvedMode } = useTheme();
  const opacityAnim = useRef(new Animated.Value(0.35)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacityAnim, {
          toValue: 0.75,
          duration: 750,
          useNativeDriver: true,
        }),
        Animated.timing(opacityAnim, {
          toValue: 0.35,
          duration: 750,
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [opacityAnim]);

  const blockColor = resolvedMode === 'dark' ? '#1F354D' : '#E2E8F0';
  const cardBg = colors.card;
  const borderColor = colors.cardBorder;

  if (type === 'kpi') {
    return (
      <View style={[styles.kpiCard, { backgroundColor: cardBg, borderColor }, style]}>
        <Animated.View style={[styles.kpiIcon, { backgroundColor: blockColor, opacity: opacityAnim }]} />
        <View style={styles.kpiContent}>
          <Animated.View style={[styles.lineShort, { backgroundColor: blockColor, opacity: opacityAnim }]} />
          <Animated.View style={[styles.lineLarge, { backgroundColor: blockColor, opacity: opacityAnim }]} />
          <Animated.View style={[styles.lineMedium, { backgroundColor: blockColor, opacity: opacityAnim }]} />
        </View>
      </View>
    );
  }

  if (type === 'row') {
    return (
      <View style={[styles.rowCard, { backgroundColor: cardBg, borderColor }, style]}>
        <Animated.View style={[styles.rowIcon, { backgroundColor: blockColor, opacity: opacityAnim }]} />
        <View style={styles.rowContent}>
          <Animated.View style={[styles.lineMedium, { backgroundColor: blockColor, opacity: opacityAnim }]} />
          <Animated.View style={[styles.lineShort, { backgroundColor: blockColor, opacity: opacityAnim, marginTop: 6 }]} />
        </View>
        <Animated.View style={[styles.rowBadge, { backgroundColor: blockColor, opacity: opacityAnim }]} />
      </View>
    );
  }

  // Default: 'product' grid card
  return (
    <View style={[styles.productCard, { backgroundColor: cardBg, borderColor }, style]}>
      <View style={styles.productTopRow}>
        <Animated.View style={[styles.productIcon, { backgroundColor: blockColor, opacity: opacityAnim }]} />
        <Animated.View style={[styles.stockPill, { backgroundColor: blockColor, opacity: opacityAnim }]} />
      </View>
      <Animated.View style={[styles.productTitle, { backgroundColor: blockColor, opacity: opacityAnim }]} />
      <Animated.View style={[styles.productPrice, { backgroundColor: blockColor, opacity: opacityAnim }]} />
      <Animated.View style={[styles.productButton, { backgroundColor: blockColor, opacity: opacityAnim }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  // Product Card Skeleton
  productCard: {
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 1,
  },
  productTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  productIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
  },
  stockPill: {
    width: 60,
    height: 18,
    borderRadius: 9,
  },
  productTitle: {
    width: '85%',
    height: 14,
    borderRadius: 7,
    marginBottom: 8,
  },
  productPrice: {
    width: '55%',
    height: 18,
    borderRadius: 9,
    marginBottom: 14,
  },
  productButton: {
    width: '100%',
    height: 34,
    borderRadius: 12,
  },

  // KPI Card Skeleton
  kpiCard: {
    flexDirection: 'row',
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'flex-start',
    gap: 14,
  },
  kpiIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
  },
  kpiContent: {
    flex: 1,
  },
  lineShort: {
    width: '40%',
    height: 12,
    borderRadius: 6,
    marginBottom: 8,
  },
  lineLarge: {
    width: '65%',
    height: 24,
    borderRadius: 6,
    marginBottom: 8,
  },
  lineMedium: {
    width: '50%',
    height: 12,
    borderRadius: 6,
  },

  // Row Card Skeleton
  rowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  rowIcon: {
    width: 38,
    height: 38,
    borderRadius: 10,
    marginRight: 12,
  },
  rowContent: {
    flex: 1,
  },
  rowBadge: {
    width: 50,
    height: 24,
    borderRadius: 12,
  },
});

import React, { useEffect, useRef } from 'react';
import { View, StyleSheet, Animated } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';

export default function SkeletonShimmer({
  lines = 3,
  card = false,
  height = 20,
  style,
  testID = 'skeleton-shimmer',
}) {
  const { colors } = useTheme();
  const animatedValue = useRef(new Animated.Value(0.3)).current;

  useEffect(() => {
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(animatedValue, {
          toValue: 0.8,
          duration: 800,
          useNativeDriver: true,
        }),
        Animated.timing(animatedValue, {
          toValue: 0.3,
          duration: 800,
          useNativeDriver: true,
        }),
      ])
    );
    animation.start();

    return () => animation.stop();
  }, [animatedValue]);

  const baseColor = colors.surfaceVariant || '#334155';

  if (card) {
    return (
      <View testID={testID} style={[styles.cardContainer, { backgroundColor: colors.surface || '#1E293B', borderColor: colors.border || '#334155' }, style]}>
        <Animated.View
          style={[
            styles.shimmerBox,
            { height: 40, width: '60%', backgroundColor: baseColor, opacity: animatedValue },
          ]}
        />
        <Animated.View
          style={[
            styles.shimmerBox,
            { height: 16, width: '90%', marginTop: 12, backgroundColor: baseColor, opacity: animatedValue },
          ]}
        />
        <Animated.View
          style={[
            styles.shimmerBox,
            { height: 16, width: '40%', marginTop: 8, backgroundColor: baseColor, opacity: animatedValue },
          ]}
        />
      </View>
    );
  }

  const items = Array.from({ length: lines });

  return (
    <View testID={testID} style={[styles.listContainer, style]}>
      {items.map((_, idx) => (
        <Animated.View
          key={`skel-line-${idx}`}
          testID={`${testID}-line-${idx}`}
          style={[
            styles.shimmerBox,
            {
              height,
              width: idx === items.length - 1 ? '70%' : '100%',
              marginBottom: 10,
              backgroundColor: baseColor,
              opacity: animatedValue,
            },
          ]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  cardContainer: {
    padding: 16,
    borderRadius: 8,
    borderWidth: 1,
    marginVertical: 8,
  },
  listContainer: {
    width: '100%',
    paddingVertical: 8,
  },
  shimmerBox: {
    borderRadius: 4,
  },
});

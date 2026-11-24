import React, { useContext } from 'react';
import { View, StyleSheet, Animated } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

// Crash-safe react-native-svg resolution
let SvgComponent = null;
let PathComponent = null;
try {
  const RNSvg = require('react-native-svg');
  SvgComponent = RNSvg.default || RNSvg.Svg;
  PathComponent = RNSvg.Path;
} catch {
  // Graceful fallback to pure React Native View geometry
}

/**
 * @param {{
 *   children?: React.ReactNode,
 *   height?: number | string,
 *   animatedTranslateY?: any,
 *   containerStyle?: any,
 * }} props
 */
export default function BrandBottomWave({
  children = undefined,
  height = '32%',
  animatedTranslateY = undefined,
  containerStyle = undefined,
  pointerEvents = 'box-none',
}) {
  const insetsContext = useContext(SafeAreaInsetsContext);
  const insets = insetsContext || { top: 0, right: 0, bottom: 0, left: 0 };
  const bottomPadding = Math.max(14, insets.bottom + 12);

  const Container = animatedTranslateY ? Animated.View : View;
  const animStyle = animatedTranslateY ? { transform: [{ translateY: animatedTranslateY }] } : null;

  return (
    <Container
      pointerEvents={pointerEvents}
      style={[
        styles.waveContainer,
        { height },
        animStyle,
        containerStyle,
      ]}
    >
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        {SvgComponent && PathComponent ? (
          <SvgComponent width="100%" height="100%" viewBox="0 0 375 240" preserveAspectRatio="none">
            {/* Layer 1 (Back Ribbon — Vibrant Emerald Green #10A37F) */}
            <PathComponent
              d="M0,68 C110,125 255,95 375,18 L375,240 L0,240 Z"
              fill="#10A37F"
            />
            {/* Layer 2 (Front Base — Deep Brand Navy #0F2942) */}
            <PathComponent
              d="M0,96 C115,152 260,122 375,48 L375,240 L0,240 Z"
              fill="#0F2942"
            />
          </SvgComponent>
        ) : (
          <View style={StyleSheet.absoluteFill}>
            <View style={styles.fallbackEmeraldLayer} />
            <View style={styles.fallbackNavyLayer} />
            <View style={styles.fallbackNavyBase} />
          </View>
        )}
      </View>

      {children ? (
        <View
          pointerEvents="box-none"
          style={[styles.footerContentContainer, { paddingBottom: bottomPadding }]}
        >
          {children}
        </View>
      ) : null}
    </Container>
  );
}

const styles = StyleSheet.create({
  waveContainer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    overflow: 'hidden',
  },
  footerContentContainer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  fallbackEmeraldLayer: {
    position: 'absolute',
    top: 20,
    left: -40,
    right: -40,
    height: 260,
    backgroundColor: '#10A37F',
    borderTopLeftRadius: 220,
    borderTopRightRadius: 80,
    transform: [{ rotate: '-6deg' }, { scaleX: 1.25 }],
  },
  fallbackNavyLayer: {
    position: 'absolute',
    top: 48,
    left: -40,
    right: -40,
    height: 260,
    backgroundColor: '#0F2942',
    borderTopLeftRadius: 220,
    borderTopRightRadius: 80,
    transform: [{ rotate: '-6deg' }, { scaleX: 1.25 }],
  },
  fallbackNavyBase: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: '40%',
    backgroundColor: '#0F2942',
  },
});

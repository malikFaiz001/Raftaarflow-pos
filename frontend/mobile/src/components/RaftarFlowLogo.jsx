// src/components/RaftarFlowLogo.jsx
import React from 'react';
import { View, Image, StyleSheet } from 'react-native';

const ICON_TWO_TONE = require('../../assets/raftar-flow-icon.png');
const LOGO_FULL = require('../../assets/raftar-flow-logo.png');

/**
 * Official Raftar Flow Brand Logo Component
 * Renders the official two-tone brand asset matching the brochure & brand guidelines:
 * - Left curve: Deep Navy (#0F2942)
 * - Right swoosh: Vibrant Emerald (#10A37F)
 *
 * Props:
 * - size: number (default: 40)
 * - variant: 'icon' | 'full' (default: 'icon')
 * - showBackground: boolean (wraps in rounded white badge container)
 * - backgroundColor: string (default: '#FFFFFF' - always white in both themes)
 * - isDark: boolean (used for subtle border handling)
 * - style: ViewStyle
 */
export default function RaftarFlowLogo({
  size = 40,
  variant = 'icon',
  showBackground = false,
  backgroundColor = '#FFFFFF',
  isDark = false,
  style = undefined,
}) {
  if (variant === 'full') {
    // Full horizontal lockup: Monogram + Raftar Flow + POINT OF SALE (aspect ratio ~ 2.8:1)
    const width = Math.round(size * 2.8);
    const height = size;
    return (
      <View style={[styles.container, style]}>
        <Image
          source={LOGO_FULL}
          style={{ width, height }}
          resizeMode="contain"
          accessibilityLabel="Raftar Flow - Point of Sale"
        />
      </View>
    );
  }

  // Official two-tone logo mark: Deep Navy (#0F2942) + Emerald (#10A37F)
  const iconSource = ICON_TWO_TONE;

  if (showBackground) {
    // Standard white badge container: borderRadius 10, padding 4, subtle border in light mode
    const borderRadius = 10;
    const padding = 4;
    const innerSize = Math.max(12, size - padding * 2);

    return (
      <View
        style={[
          styles.container,
          {
            width: size,
            height: size,
            backgroundColor: '#FFFFFF', // Always white in both Light and Dark mode
            borderRadius,
            padding,
            borderWidth: isDark ? 0 : 1,
            borderColor: isDark ? 'transparent' : '#E2E8F0',
            alignItems: 'center',
            justifyContent: 'center',
          },
          style,
        ]}
      >
        <Image
          source={iconSource}
          style={{ width: innerSize, height: innerSize }}
          resizeMode="contain"
          accessibilityLabel="Raftar Flow Logo"
        />
      </View>
    );
  }

  return (
    <View style={[styles.container, style]}>
      <Image
        source={iconSource}
        style={{ width: size, height: size }}
        resizeMode="contain"
        accessibilityLabel="Raftar Flow Logo"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});

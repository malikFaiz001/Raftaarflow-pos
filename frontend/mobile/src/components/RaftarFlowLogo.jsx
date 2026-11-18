// src/components/RaftarFlowLogo.jsx
import React from 'react';
import { View, Image, StyleSheet } from 'react-native';

const ICON_LIGHT = require('../../assets/raftar-flow-icon.png');
const ICON_WHITE = require('../../assets/raftar-flow-icon-white.png');
const LOGO_FULL = require('../../assets/raftar-flow-logo.png');

/**
 * Official Raftar Flow Brand Logo Component
 * Renders the official brand asset replicating the brochure design:
 * - Left: Deep Navy (#0F2942) top hook curving down with flat base cut
 * - Right: Vibrant Emerald (#10A37F) checkmark/swoosh stroke sweeping up
 *
 * Props:
 * - size: number (default: 40)
 * - variant: 'icon' | 'full' (default: 'icon')
 * - showBackground: boolean (wraps in rounded container)
 * - backgroundColor: string (default: '#0F2942')
 * - isDark: boolean
 * - style: ViewStyle
 */
export default function RaftarFlowLogo({
  size = 40,
  variant = 'icon',
  showBackground = false,
  backgroundColor = '#0F2942',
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

  // Icon variant: Navy + Emerald for light backgrounds, White + Emerald for dark containers
  const isDarkContainer = showBackground ? (backgroundColor === '#0F2942' || backgroundColor === '#112031') : isDark;
  const iconSource = isDarkContainer ? ICON_WHITE : ICON_LIGHT;

  if (showBackground) {
    const borderRadius = Math.round(size * 0.24);
    const padding = Math.max(3, Math.round(size * 0.12));
    const innerSize = size - padding * 2;

    return (
      <View
        style={[
          styles.container,
          {
            width: size,
            height: size,
            backgroundColor,
            borderRadius,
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

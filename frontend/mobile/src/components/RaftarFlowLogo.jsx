// src/components/RaftarFlowLogo.jsx
import React from 'react';
import { View, Image, StyleSheet } from 'react-native';

const ICON_TWO_TONE = require('../../assets/raftar-flow-icon.png');
const LOGO_FULL = require('../../assets/raftar-flow-logo.png');

/**
 * Official Raftar Flow Brand Logo Component
 * Renders the official two-tone brand asset matching brand guidelines:
 * - Left curve: Deep Navy (#0F2942)
 * - Right swoosh: Vibrant Emerald (#10A37F)
 *
 * Props:
 * - size: number (default: 40)
 * - variant: 'icon' | 'full' (default: 'icon')
 * - showBackground: boolean (wraps in rounded white badge container)
 * - backgroundColor: string (default: '#FFFFFF' - always pure white)
 * - isDark: boolean (in dark mode gives rounded white badge for high contrast)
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

  if (showBackground || isDark) {
    // Pure white badge container: zero gray tint, zero border, zero shadow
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
            backgroundColor: '#FFFFFF', // Hardcoded pure white in all modes
            borderRadius,
            padding,
            borderWidth: 0,
            borderColor: 'transparent',
            elevation: 0,
            shadowOpacity: 0,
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

  // Light Mode default: Pure white background, zero borders, zero elevation
  return (
    <View
      style={[
        styles.container,
        {
          width: size,
          height: size,
          backgroundColor: '#FFFFFF',
          borderWidth: 0,
          elevation: 0,
          shadowOpacity: 0,
          alignItems: 'center',
          justifyContent: 'center',
        },
        style,
      ]}
    >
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

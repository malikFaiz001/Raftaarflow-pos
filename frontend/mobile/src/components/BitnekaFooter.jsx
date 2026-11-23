import React from 'react';
import { View, Text, TouchableOpacity, Linking, StyleSheet } from 'react-native';
import { useTheme } from '../theme/ThemeContext';

/**
 * @param {{ variant?: 'onLight' | 'onDark', style?: any }} props
 */
export default function BitnekaFooter({ variant = 'onLight', style = undefined }) {
  const { isDark } = useTheme();

  const handleCall = () => {
    Linking.openURL('tel:+923330200750').catch((err) => {
      if (typeof __DEV__ !== 'undefined' && __DEV__) {
        console.warn('Could not open phone dialer', err);
      }
    });
  };

  const isOnDark = variant === 'onDark';

  const companyColor = isOnDark
    ? 'rgba(255, 255, 255, 0.85)'
    : (isDark ? '#94A3B8' : '#64748B');

  const phoneColor = isOnDark
    ? 'rgba(255, 255, 255, 0.70)'
    : (isDark ? '#64748B' : '#94A3B8');

  return (
    <View style={[styles.container, style]}>
      <Text style={[styles.companyText, { color: companyColor }]}>
        Product by Bitneka Technologies
      </Text>
      <TouchableOpacity
        onPress={handleCall}
        activeOpacity={0.7}
        accessibilityRole="link"
        accessibilityLabel="Call Bitneka Technologies at +923330200750"
      >
        <Text style={[styles.phoneText, { color: phoneColor }]}>
          Cell: +923330200750
        </Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  companyText: {
    fontSize: 11,
    fontWeight: '600',
    textAlign: 'center',
    letterSpacing: 0.3,
  },
  phoneText: {
    fontSize: 11,
    fontWeight: '500',
    textAlign: 'center',
    marginTop: 2,
    letterSpacing: 0.3,
  },
});

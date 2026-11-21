// src/components/states/TooManyAttemptsState.jsx
import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';

export default function TooManyAttemptsState({
  secondsRemaining = 60,
  onCooldownFinish = null,
  testID = 'too-many-attempts-state',
}) {
  const { colors, isDark } = useTheme();
  const [countdown, setCountdown] = useState(secondsRemaining);

  useEffect(() => {
    setCountdown(secondsRemaining);
  }, [secondsRemaining]);

  useEffect(() => {
    if (countdown <= 0) {
      if (onCooldownFinish) onCooldownFinish();
      return;
    }
    const timer = setInterval(() => {
      setCountdown((c) => {
        if (c <= 1) {
          clearInterval(timer);
          if (onCooldownFinish) onCooldownFinish();
          return 0;
        }
        return c - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [countdown, onCooldownFinish]);

  return (
    <View style={styles.container} testID={testID}>
      <View style={[styles.iconCircle, { backgroundColor: isDark ? '#422006' : '#FEF3C7' }]}>
        <Text style={styles.icon}>⏳</Text>
      </View>
      <Text style={[styles.title, { color: colors.text || '#0F172A' }]}>
        Too Many Attempts
      </Text>
      <Text style={[styles.message, { color: colors.textSecondary || '#64748B' }]}>
        Rate limit reached to protect account security. Please wait before trying again.
      </Text>

      <View style={[styles.timerBox, { backgroundColor: isDark ? '#1E293B' : '#F1F5F9', borderColor: colors.border }]}>
        <Text style={[styles.timerNumber, { color: colors.primary || '#0284C7' }]}>
          {countdown}s
        </Text>
        <Text style={[styles.timerLabel, { color: colors.textSecondary || '#64748B' }]}>
          {countdown > 0 ? 'Retry available shortly' : 'You can try again now'}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  icon: {
    fontSize: 28,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 6,
  },
  message: {
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
    marginBottom: 18,
    maxWidth: 280,
  },
  timerBox: {
    paddingHorizontal: 24,
    paddingVertical: 14,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    minWidth: 180,
  },
  timerNumber: {
    fontSize: 28,
    fontWeight: '800',
  },
  timerLabel: {
    fontSize: 12,
    marginTop: 4,
    fontWeight: '600',
  },
});

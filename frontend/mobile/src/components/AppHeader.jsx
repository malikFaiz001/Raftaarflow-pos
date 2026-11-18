// src/components/AppHeader.jsx
import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useTheme } from '../theme/ThemeContext';
import RaftarFlowLogo from './RaftarFlowLogo';

/**
 * Persistent Top App Header matching the Figma mockups:
 * - Left: Official Raftar Flow Logo Mark + Brand Title + REGISTER 01
 * - Right: Sun/Moon Theme Toggle Button + Profile Avatar Button
 */
export default function AppHeader({ subtitle = 'REGISTER 01' }) {
  const navigation = useNavigation();
  const { colors, resolvedMode, setPreference } = useTheme();

  const handleToggleTheme = () => {
    const nextTheme = resolvedMode === 'dark' ? 'light' : 'dark';
    setPreference(nextTheme);
  };

  const handleOpenProfile = () => {
    try {
      navigation.navigate('Profile');
    } catch (_) {
      // If already on Profile or stack differs
    }
  };

  const isDark = resolvedMode === 'dark';

  return (
    <View
      style={[
        styles.header,
        {
          backgroundColor: colors.card,
          borderBottomColor: colors.border,
        },
      ]}
    >
      {/* Left: Raftar Flow Logo & Title */}
      <View style={styles.headerLeft}>
        <RaftarFlowLogo
          size={38}
          showBackground={true}
          backgroundColor="#0F2942"
          emeraldColor="#10A37F"
        />
        <View style={styles.titleContainer}>
          <View style={styles.brandRow}>
            <Text style={[styles.headerTitle, { color: colors.text }]}>Raftar Flow</Text>
            <View style={styles.onlineDot} />
          </View>
          <Text style={[styles.headerSubtitle, { color: colors.textMuted }]}>{subtitle}</Text>
        </View>
      </View>

      {/* Right: Theme Toggle & Profile Avatar */}
      <View style={styles.headerRight}>
        {/* Sun/Moon Theme Toggle */}
        <TouchableOpacity
          style={[styles.actionBtn, { backgroundColor: colors.surfaceSubtle, borderColor: colors.border }]}
          onPress={handleToggleTheme}
          activeOpacity={0.7}
          accessibilityLabel="Toggle Light and Dark Theme"
        >
          <Text style={styles.actionIcon}>{isDark ? '☀️' : '🌙'}</Text>
        </TouchableOpacity>

        {/* Profile Avatar Button */}
        <TouchableOpacity
          style={[styles.actionBtn, styles.profileBtn, { backgroundColor: colors.surfaceSubtle, borderColor: colors.border }]}
          onPress={handleOpenProfile}
          activeOpacity={0.7}
          accessibilityLabel="Open Cashier Profile"
        >
          <Text style={styles.profileIcon}>👤</Text>
          <View style={styles.profileActiveIndicator} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  titleContainer: {
    justifyContent: 'center',
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  onlineDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#10A37F',
  },
  headerSubtitle: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
    marginTop: 1,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  actionBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  actionIcon: {
    fontSize: 16,
  },
  profileBtn: {
    position: 'relative',
    borderRadius: 19,
  },
  profileIcon: {
    fontSize: 16,
  },
  profileActiveIndicator: {
    position: 'absolute',
    bottom: 3,
    right: 3,
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: '#10A37F',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
});

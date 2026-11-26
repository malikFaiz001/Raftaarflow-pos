// src/components/AppHeader.jsx
import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Image } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useTheme } from '../theme/ThemeContext';
import RaftarFlowLogo from './RaftarFlowLogo';

const PROFILE_AVATAR = require('../../assets/profile-avatar-3d.png');

/**
 * Persistent Top App Header matching the Figma mockups:
 * - Left: Official Raftar Flow Logo Mark + Brand Title + REGISTER 01
 * - Right: Sun/Moon Theme Toggle Button + Profile Avatar Button
 */
export default function AppHeader({ subtitle = '' } = {}) {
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
      {/* Left: Raftar Flow Logo & Title (Seamless - pure white #FFFFFF, zero grayish tint) */}
      <View style={styles.headerLeft}>
        <View
          style={[
            styles.logoWrapper,
            {
              backgroundColor: '#FFFFFF',
              borderRadius: isDark ? 10 : 0,
              padding: isDark ? 2 : 0,
              borderWidth: 0,
              elevation: 0,
              shadowOpacity: 0,
            },
          ]}
        >
          <RaftarFlowLogo
            size={isDark ? 32 : 36}
            showBackground={false}
            backgroundColor="#FFFFFF"
            isDark={isDark}
          />
        </View>
        <View style={styles.titleContainer}>
          <View style={styles.brandRow}>
            <Text style={[styles.headerTitle, { color: colors.text }]}>Raftar Flow</Text>
            <View style={styles.onlineDot} />
          </View>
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
          style={styles.profileBtnWrapper}
          onPress={handleOpenProfile}
          activeOpacity={0.7}
          accessibilityLabel="Open Cashier Profile"
        >
          <View
            style={[
              styles.profileAvatarContainer,
              { borderColor: isDark ? '#1E293B' : '#E2E8F0' },
            ]}
          >
            <Image
              source={PROFILE_AVATAR}
              style={styles.headerProfileAvatar}
              resizeMode="cover"
              accessibilityLabel="Profile Avatar"
            />
          </View>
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
  logoWrapper: {
    alignItems: 'center',
    justifyContent: 'center',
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
  profileBtnWrapper: {
    width: 38,
    height: 38,
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileAvatarContainer: {
    width: 38,
    height: 38,
    borderRadius: 19,
    overflow: 'hidden',
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
  headerProfileAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
  },
  profileActiveIndicator: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#10A37F',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
    zIndex: 1,
  },
});

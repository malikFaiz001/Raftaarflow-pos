import React from 'react';
import { Text, TouchableOpacity, View, StyleSheet } from 'react-native';
import { useTheme } from '../theme/ThemeContext';

export default function ThemeSelector() {
  const { colors, preference, setPreference } = useTheme();
  return <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
    <Text style={[styles.title, { color: colors.text }]}>Appearance</Text>
    <Text style={[styles.description, { color: colors.textSecondary }]}>Choose how Raftaar Flow looks on this device.</Text>
    <View style={styles.options}>{['light', 'dark', 'system'].map((option) => {
      const selected = preference === option;
      return <TouchableOpacity key={option} accessibilityRole="radio" accessibilityState={{ selected }} onPress={() => setPreference(option)} style={[styles.option, { borderColor: selected ? colors.primary : colors.border, backgroundColor: selected ? colors.surfaceMuted : colors.surface }]}>
        <Text style={[styles.optionText, { color: selected ? colors.primary : colors.textSecondary }]}>{option === 'system' ? 'System' : option[0].toUpperCase() + option.slice(1)}</Text>
      </TouchableOpacity>;
    })}</View>
  </View>;
}
const styles = StyleSheet.create({ card: { borderWidth: 1, borderRadius: 16, padding: 16, marginBottom: 20 }, title: { fontSize: 16, fontWeight: '800' }, description: { fontSize: 13, marginTop: 4, marginBottom: 14 }, options: { flexDirection: 'row', gap: 8 }, option: { flex: 1, minHeight: 42, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center' }, optionText: { fontSize: 13, fontWeight: '700' } });

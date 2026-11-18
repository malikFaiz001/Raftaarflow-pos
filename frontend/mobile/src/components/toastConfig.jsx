import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

const BrandToast = ({ variant, text1, text2 }) => {
  const isError = variant === 'error';

  return (
    <View style={[styles.card, isError ? styles.errorCard : styles.successCard]}>
      <View style={[styles.iconCircle, isError ? styles.errorIconCircle : styles.successIconCircle]}>
        <Text style={[styles.icon, isError ? styles.errorIcon : styles.successIcon]}>
          {isError ? '!' : '✓'}
        </Text>
      </View>
      <View style={styles.content}>
        {!!text1 && <Text style={styles.title}>{text1}</Text>}
        {!!text2 && <Text style={styles.message}>{text2}</Text>}
      </View>
    </View>
  );
};

/** @type {import('react-native-toast-message').ToastConfig} */
export const toastConfig = {
  success: ({ text1, text2 }) => <BrandToast variant="success" text1={text1} text2={text2} />,
  error: ({ text1, text2 }) => <BrandToast variant="error" text1={text1} text2={text2} />,
};

const styles = StyleSheet.create({
  card: {
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    flexDirection: 'row',
    marginHorizontal: 16,
    minHeight: 64,
    paddingHorizontal: 14,
    paddingVertical: 12,
    shadowColor: '#0F2942',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 12,
    elevation: 5,
    width: '92%',
  },
  successCard: { borderLeftColor: '#10A37F', borderLeftWidth: 6 },
  errorCard: { borderLeftColor: '#DC2626', borderLeftWidth: 6 },
  iconCircle: {
    alignItems: 'center',
    borderRadius: 12,
    height: 24,
    justifyContent: 'center',
    marginRight: 10,
    width: 24,
  },
  successIconCircle: { backgroundColor: '#D1FAE5' },
  errorIconCircle: { backgroundColor: '#FEE2E2' },
  icon: { fontSize: 16, fontWeight: '800' },
  successIcon: { color: '#10A37F' },
  errorIcon: { color: '#DC2626' },
  content: { flex: 1 },
  title: { color: '#0F2942', fontSize: 15, fontWeight: '800' },
  message: { color: '#475569', fontSize: 13, lineHeight: 18, marginTop: 2 },
});

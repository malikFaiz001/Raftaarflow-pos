// src/components/PostLoginPromoModal.jsx
import React, { useEffect, useState, useRef } from 'react';
import {
  Modal,
  View,
  Text,
  Image,
  TouchableOpacity,
  Linking,
  StyleSheet,
  Platform,
  Dimensions,
} from 'react-native';

const PROMO_IMAGE = require('../../assets/promo-printer-ad.jpg');
const WHATSAPP_URL =
  'https://wa.me/923330200750?text=Hi%2C%20I%20am%20interested%20in%20the%20Raftar%20Flow%20thermal%20printer%20and%20paper%20rolls.';

const resolvedSource = Image.resolveAssetSource ? Image.resolveAssetSource(PROMO_IMAGE) : null;
const naturalRatio = resolvedSource?.width && resolvedSource?.height
  ? resolvedSource.width / resolvedSource.height
  : 0.6748;

export default function PostLoginPromoModal({ visible, onClose }) {
  const [secondsLeft, setSecondsLeft] = useState(10);
  const timerRef = useRef(null);

  // Compute dynamic card dimensions strictly sized to fit screen without cropping
  const { width: screenWidth, height: screenHeight } = Dimensions.get('window');
  const maxCardWidth = Math.min(screenWidth - 48, 340);
  const maxCardHeight = screenHeight * 0.78;

  let cardWidth = maxCardWidth;
  let cardHeight = cardWidth / naturalRatio;
  if (cardHeight > maxCardHeight) {
    cardHeight = maxCardHeight;
    cardWidth = cardHeight * naturalRatio;
  }

  useEffect(() => {
    if (visible) {
      setSecondsLeft(10);
      if (timerRef.current) clearInterval(timerRef.current);
      timerRef.current = setInterval(() => {
        setSecondsLeft((prev) => {
          if (prev <= 1) {
            if (timerRef.current) clearInterval(timerRef.current);
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    } else {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    }

    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [visible]);

  const handleOpenWhatsApp = () => {
    Linking.openURL(WHATSAPP_URL).catch((err) => {
      console.warn('Could not open WhatsApp URL:', err);
    });
  };

  const handleRequestClose = () => {
    if (secondsLeft === 0 && onClose) {
      onClose();
    }
  };

  return (
    <Modal
      transparent
      visible={visible}
      animationType="fade"
      onRequestClose={handleRequestClose}
      statusBarTranslucent
    >
      <View style={styles.backdrop}>
        <View style={[styles.card, { width: cardWidth, height: cardHeight }]}>
          <TouchableOpacity
            activeOpacity={0.9}
            onPress={handleOpenWhatsApp}
            accessibilityRole="link"
            accessibilityLabel="Contact us on WhatsApp for thermal printer and paper rolls"
            style={styles.imageWrapper}
          >
            <Image
              source={PROMO_IMAGE}
              style={styles.adImage}
              resizeMode="contain"
              accessibilityLabel="Raftar Flow & Bitneka Promotional Ad"
            />
          </TouchableOpacity>

          {secondsLeft > 0 ? (
            <View
              style={styles.countdownBadge}
              accessibilityLabel={`${secondsLeft} seconds remaining`}
            >
              <Text style={styles.countdownText}>{`${secondsLeft}s`}</Text>
            </View>
          ) : (
            <TouchableOpacity
              style={styles.closeBtn}
              onPress={onClose}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Close promo ad"
              testID="close-promo-ad-btn"
            >
              <Text style={styles.closeIcon}>✕</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 41, 66, 0.72)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingVertical: 48,
  },
  card: {
    maxWidth: 340,
    maxHeight: '78%',
    borderRadius: 20,
    overflow: 'hidden',
    backgroundColor: '#FFFFFF',
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
    ...Platform.select({
      ios: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.25,
        shadowRadius: 12,
      },
      android: {
        elevation: 10,
      },
    }),
  },
  imageWrapper: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  adImage: {
    width: '100%',
    height: '100%',
    aspectRatio: 0.68,
  },
  countdownBadge: {
    position: 'absolute',
    top: 10,
    right: 10,
    backgroundColor: 'rgba(15, 41, 66, 0.85)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    zIndex: 20,
    elevation: 10,
  },
  countdownText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  closeBtn: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(15, 41, 66, 0.85)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 20,
    elevation: 10,
  },
  closeIcon: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
    lineHeight: 18,
    textAlign: 'center',
  },
});

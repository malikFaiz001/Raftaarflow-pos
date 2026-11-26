// App.tsx
import React, { useEffect, useRef, useState } from 'react';

declare const process: any;

// Suppress console output in production builds to prevent credential/state leakage
if (typeof __DEV__ !== 'undefined' && !__DEV__) {
  console.log = () => {};
  console.info = () => {};
  console.debug = () => {};
}

import { NavigationContainer, DefaultTheme, DarkTheme, Theme } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import {
  Text,
  StyleSheet,
  View,
  ActivityIndicator,
  Animated,
  StatusBar,
  Platform,
  Image,
  Easing,
  AppState,
} from 'react-native';
const RAFTAR_LOGO = require('./assets/raftar-flow-logo.png');
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import Toast from 'react-native-toast-message';

import BrandBottomWave from './src/components/BrandBottomWave';
import BitnekaFooter from './src/components/BitnekaFooter';

import { AuthProvider, useAuth } from './src/context/AuthContext';
import { ThemeProvider, useTheme } from './src/theme/ThemeContext';
import { toastConfig } from './src/components/toastConfig';
import LoginScreen from './src/screens/LoginScreen';
import RegisterScreen from './src/screens/RegisterScreen';
import RegistrationScreen from './src/screens/RegistrationScreen';
import InventoryScreen from './src/screens/InventoryScreen';
import SalesHistoryScreen from './src/screens/SalesHistoryScreen';
import AnalysisScreen from './src/screens/AnalysisScreen';
import ProfileScreen from './src/screens/ProfileScreen';
import CategoriesScreen from './src/screens/CategoriesScreen';
import PostLoginPromoModal from './src/components/PostLoginPromoModal';

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();

const renderRegisterIcon = ({ color }: { color: string }) => (
  <Text style={{ color, fontSize: 20, fontWeight: '700' }}>⊞</Text>
);
const renderInventoryIcon = ({ color }: { color: string }) => (
  <Text style={{ color, fontSize: 20 }}>⬡</Text>
);
const renderSalesIcon = ({ color }: { color: string }) => (
  <Text style={{ color, fontSize: 18 }}>🧾</Text>
);
const renderAnalysisIcon = ({ color }: { color: string }) => (
  <Text style={{ color, fontSize: 18 }}>📊</Text>
);

function MainTabs() {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();

  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textSecondary,
        tabBarLabelStyle: styles.tabLabel,
        tabBarStyle: [
          styles.tabBar,
          {
            backgroundColor: colors.navigation,
            borderTopColor: colors.border,
            height: 60 + insets.bottom,
            paddingBottom: insets.bottom > 0 ? insets.bottom : 8,
          },
        ],
      }}
    >
      <Tab.Screen
        name="Register"
        component={RegisterScreen}
        options={{ tabBarIcon: renderRegisterIcon }}
      />
      <Tab.Screen
        name="Inventory"
        component={InventoryScreen}
        options={{ tabBarIcon: renderInventoryIcon }}
      />
      <Tab.Screen
        name="Sales"
        component={SalesHistoryScreen}
        options={{ tabBarIcon: renderSalesIcon }}
      />
      <Tab.Screen
        name="Analysis"
        component={AnalysisScreen}
        options={{ tabBarIcon: renderAnalysisIcon }}
      />
    </Tab.Navigator>
  );
}

function LaunchSplashScreen() {
  const scaleAnim = useRef(new Animated.Value(0.94)).current;
  const opacityAnim = useRef(new Animated.Value(0)).current;
  const waveTranslateY = useRef(new Animated.Value(40)).current;

  useEffect(() => {
    if (Platform.OS === 'android') {
      (StatusBar as any).setBackgroundColor?.('#FFFFFF', true);
    }
    Animated.parallel([
      Animated.timing(scaleAnim, {
        toValue: 1,
        duration: 450,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(opacityAnim, {
        toValue: 1,
        duration: 450,
        useNativeDriver: true,
      }),
      Animated.timing(waveTranslateY, {
        toValue: 0,
        duration: 550,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();
  }, [scaleAnim, opacityAnim, waveTranslateY]);

  return (
    <View style={styles.splashContainer}>
      <StatusBar barStyle="dark-content" />

      {/* Optical center: Logo + Spinner shifted upward */}
      <Animated.View
        style={[
          styles.splashContent,
          {
            opacity: opacityAnim,
            transform: [{ translateY: -45 }, { scale: scaleAnim }],
          },
        ]}
      >
        <Image
          source={RAFTAR_LOGO}
          style={styles.splashLogo}
          resizeMode="contain"
          accessibilityLabel="Raftar Flow"
        />
        <ActivityIndicator style={styles.splashSpinner} size="large" color="#10A37F" />
      </Animated.View>

      {/* Two-Tone Sweeping Wave Footer Container (Brochure Design) */}
      <BrandBottomWave animatedTranslateY={waveTranslateY}>
        <Text style={styles.footerTagline}>FAST  •  SAFE  •  RELIABLE</Text>
        <View style={{ marginTop: 6 }}>
          <BitnekaFooter variant="onDark" />
        </View>
      </BrandBottomWave>
    </View>
  );
}

const SPLASH_MIN_DURATION_MS =
  process.env.NODE_ENV === 'test' || process.env.JEST_WORKER_ID ? 0 : 3000;

function NavigationRoot() {
  const { isAuthenticated, isLoading: authLoading, showPostLoginAd, setShowPostLoginAd } = useAuth();
  const { colors, ready: themeReady, resolvedMode } = useTheme();
  const coldStartTriggeredRef = useRef(false);
  const [minSplashDone, setMinSplashDone] = useState(SPLASH_MIN_DURATION_MS === 0);

  // Guarantee minimum 3-second splash screen display before transitioning to Login/Register
  useEffect(() => {
    if (SPLASH_MIN_DURATION_MS === 0) {
      setMinSplashDone(true);
      return;
    }
    const timer = setTimeout(() => {
      setMinSplashDone(true);
    }, SPLASH_MIN_DURATION_MS);
    return () => clearTimeout(timer);
  }, []);

  const isSplashVisible = authLoading || !themeReady || !minSplashDone;

  // Trigger promo ad on cold start with restored session (immediately after splash transitions)
  useEffect(() => {
    if (!isSplashVisible && isAuthenticated && !coldStartTriggeredRef.current) {
      coldStartTriggeredRef.current = true;
      setShowPostLoginAd(true);
    }
  }, [isSplashVisible, isAuthenticated, setShowPostLoginAd]);

  // Trigger promo ad when app returns to foreground from background
  useEffect(() => {
    const subscription = AppState?.addEventListener
      ? AppState.addEventListener('change', (nextAppState) => {
          if (nextAppState === 'active' && isAuthenticated) {
            setShowPostLoginAd(true);
          }
        })
      : null;
    return () => {
      if (subscription?.remove) {
        subscription.remove();
      }
    };
  }, [isAuthenticated, setShowPostLoginAd]);

  // Prevent initial theme flash, auth race conditions, and ensure smooth 3s brand splash
  if (isSplashVisible) {
    return <LaunchSplashScreen />;
  }

  // Construct complete, type-safe navigation theme containing required fonts
  const baseTheme = resolvedMode === 'dark' ? DarkTheme : DefaultTheme;
  const navTheme: Theme = {
    ...baseTheme,
    dark: resolvedMode === 'dark',
    colors: {
      ...baseTheme.colors,
      primary: colors.primary,
      background: colors.background,
      card: colors.navigation,
      text: colors.text,
      border: colors.border,
      notification: colors.accent,
    },
  };

  return (
    <NavigationContainer theme={navTheme}>
      <Stack.Navigator screenOptions={{ headerShown: false }}>
        {!isAuthenticated ? (
          <>
            <Stack.Screen name="Login" component={LoginScreen} />
            <Stack.Screen name="Registration" component={RegistrationScreen} />
          </>
        ) : (
          <>
            <Stack.Screen name="MainTabs" component={MainTabs} />
            <Stack.Screen name="Profile" component={ProfileScreen} />
            <Stack.Screen name="Categories" component={CategoriesScreen} />
          </>
        )}
      </Stack.Navigator>
      {isAuthenticated && (
        <PostLoginPromoModal
          visible={showPostLoginAd}
          onClose={() => setShowPostLoginAd(false)}
        />
      )}
    </NavigationContainer>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <AuthProvider>
          <NavigationRoot />
          <Toast config={toastConfig} topOffset={56} />
        </AuthProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  tabBar: {
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    paddingTop: 6,
  },
  tabLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  splashContainer: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  splashContent: {
    alignItems: 'center',
    zIndex: 1,
  },
  splashLogo: {
    width: 250,
    height: 100,
  },
  splashSpinner: {
    marginTop: 28,
  },
  footerTagline: {
    color: 'rgba(255, 255, 255, 0.75)',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1.2,
    textAlign: 'center',
    textTransform: 'uppercase',
  },
});

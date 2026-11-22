// App.tsx
import React, { useEffect, useRef } from 'react';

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
} from 'react-native';
const RAFTAR_LOGO = require('./assets/raftar-flow-logo.png');
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import Toast from 'react-native-toast-message';

// Crash-safe react-native-svg resolution
let SvgComponent: any = null;
let PathComponent: any = null;
try {
  const RNSvg = require('react-native-svg');
  SvgComponent = RNSvg.default || RNSvg.Svg;
  PathComponent = RNSvg.Path;
} catch {
  // Graceful fallback to pure React Native View geometry
}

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
  const insets = useSafeAreaInsets();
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
      <Animated.View
        pointerEvents="none"
        style={[
          styles.waveContainer,
          {
            transform: [{ translateY: waveTranslateY }],
          },
        ]}
      >
        {SvgComponent && PathComponent ? (
          <SvgComponent width="100%" height="100%" viewBox="0 0 375 240" preserveAspectRatio="none">
            {/* Layer 1 (Back Ribbon — Vibrant Emerald Green #10A37F) */}
            <PathComponent
              d="M0,68 C110,125 255,95 375,18 L375,240 L0,240 Z"
              fill="#10A37F"
            />
            {/* Layer 2 (Front Base — Deep Brand Navy #0F2942) */}
            <PathComponent
              d="M0,96 C115,152 260,122 375,48 L375,240 L0,240 Z"
              fill="#0F2942"
            />
          </SvgComponent>
        ) : (
          <View style={StyleSheet.absoluteFill}>
            <View style={styles.fallbackEmeraldLayer} />
            <View style={styles.fallbackNavyLayer} />
            <View style={styles.fallbackNavyBase} />
          </View>
        )}

        {/* Subtle Brand Footer Tagline inside the Navy Wave */}
        <View style={[styles.footerTextContainer, { paddingBottom: Math.max(16, insets.bottom + 16) }]}>
          <Text style={styles.footerTagline}>FAST  •  SAFE  •  RELIABLE</Text>
        </View>
      </Animated.View>
    </View>
  );
}

function NavigationRoot() {
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const { colors, ready: themeReady, resolvedMode } = useTheme();

  // Prevent initial theme flash and race conditions during startup
  if (authLoading || !themeReady) {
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
          </>
        )}
      </Stack.Navigator>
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
  waveContainer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: '32%',
    overflow: 'hidden',
  },
  footerTextContainer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerTagline: {
    color: 'rgba(255, 255, 255, 0.75)',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1.2,
    textAlign: 'center',
    textTransform: 'uppercase',
  },
  fallbackEmeraldLayer: {
    position: 'absolute',
    top: 20,
    left: -40,
    right: -40,
    height: 260,
    backgroundColor: '#10A37F',
    borderTopLeftRadius: 220,
    borderTopRightRadius: 80,
    transform: [{ rotate: '-6deg' }, { scaleX: 1.25 }],
  },
  fallbackNavyLayer: {
    position: 'absolute',
    top: 48,
    left: -40,
    right: -40,
    height: 260,
    backgroundColor: '#0F2942',
    borderTopLeftRadius: 220,
    borderTopRightRadius: 80,
    transform: [{ rotate: '-6deg' }, { scaleX: 1.25 }],
  },
  fallbackNavyBase: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: '40%',
    backgroundColor: '#0F2942',
  },
});

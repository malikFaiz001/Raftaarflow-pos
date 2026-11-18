// App.tsx
import React, { useEffect, useRef } from 'react';
import { NavigationContainer, DefaultTheme, DarkTheme, Theme } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Text, StyleSheet, View, ActivityIndicator, Animated, StatusBar, Platform, Image } from 'react-native';
const RAFTAR_LOGO = require('./assets/raftar-flow-logo.png');
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import Toast from 'react-native-toast-message';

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
const renderProfileIcon = ({ color }: { color: string }) => (
  <Text style={{ color, fontSize: 18 }}>⚙️</Text>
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
      <Tab.Screen
        name="Profile"
        component={ProfileScreen}
        options={{ tabBarIcon: renderProfileIcon }}
      />
    </Tab.Navigator>
  );
}

function LaunchSplashScreen() {
  const scaleAnim = useRef(new Animated.Value(0.88)).current;
  const opacityAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (Platform.OS === 'android') {
      (StatusBar as any).setBackgroundColor?.('#FFFFFF', true);
    }
    Animated.parallel([
      Animated.spring(scaleAnim, {
        toValue: 1,
        friction: 6,
        tension: 40,
        useNativeDriver: true,
      }),
      Animated.timing(opacityAnim, {
        toValue: 1,
        duration: 450,
        useNativeDriver: true,
      }),
    ]).start();
  }, [scaleAnim, opacityAnim]);

  return (
    <View style={[styles.splashContainer, { backgroundColor: '#FFFFFF' }]}>
      <StatusBar barStyle="dark-content" />
      <Animated.View style={{ opacity: opacityAnim, transform: [{ scale: scaleAnim }], alignItems: 'center', zIndex: 1 }}>
        <Image
          source={RAFTAR_LOGO}
          style={{ width: 250, height: 100 }}
          resizeMode="contain"
          accessibilityLabel="Raftar Flow"
        />
        <ActivityIndicator style={{ marginTop: 28 }} size="large" color="#10A37F" />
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
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  splashLogo: {
    width: 72,
    height: 72,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 12,
    elevation: 4,
  },
  splashTitle: {
    fontSize: 28,
    fontWeight: '800',
  },
  splashTagline: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 2,
    marginTop: 4,
    marginBottom: 4,
  },
  splashSubtitle: {
    fontSize: 13,
    marginTop: 2,
  },
});

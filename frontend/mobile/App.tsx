import React from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Text, StyleSheet } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

import RegisterScreen from './src/screens/RegisterScreen';
import InventoryScreen from './src/screens/InventoryScreen';
import AnalysisScreen from './src/screens/AnalysisScreen';
import CategoriesScreen from './src/screens/CategoriesScreen';
import ProfileScreen from './src/screens/ProfileScreen';

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();

// 1. We create the Bottom Tab Navigator here
function MainTabs() {
  const insets = useSafeAreaInsets();

  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: '#2563EB',
        tabBarInactiveTintColor: '#64748B',
        tabBarLabelStyle: styles.tabLabel,
        tabBarStyle: [
          styles.tabBar,
          {
            height: 60 + insets.bottom,
            paddingBottom: insets.bottom > 0 ? insets.bottom : 8,
          },
        ],
      }}
    >
      <Tab.Screen name="Register" component={RegisterScreen} options={{ tabBarIcon: ({ color }) => <Text style={{ color, fontSize: 18 }}>📦</Text> }} />
      <Tab.Screen name="Inventory" component={InventoryScreen} options={{ tabBarIcon: ({ color }) => <Text style={{ color, fontSize: 18 }}>🧊</Text> }} />
      <Tab.Screen name="Analysis" component={AnalysisScreen} options={{ tabBarIcon: ({ color }) => <Text style={{ color, fontSize: 18 }}>📊</Text> }} />
      <Tab.Screen name="Categories" component={CategoriesScreen} options={{ tabBarIcon: ({ color }) => <Text style={{ color, fontSize: 18 }}>🏷️</Text> }} />
    </Tab.Navigator>
  );
}

// 2. We wrap the Tabs and the Profile screen in a Stack Navigator
export default function App() {
  return (
    <SafeAreaProvider>
      <NavigationContainer>
        <Stack.Navigator screenOptions={{ headerShown: false }}>
          {/* Main app with bottom tabs */}
          <Stack.Screen name="MainTabs" component={MainTabs} />
          
          {/* Profile screen pushes over the tabs */}
          <Stack.Screen name="Profile" component={ProfileScreen} />
        </Stack.Navigator>
      </NavigationContainer>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  tabBar: { 
    backgroundColor: '#FFFFFF', 
    borderTopWidth: 1, 
    borderTopColor: '#E2E8F0', 
    paddingTop: 6 
  },
  tabLabel: { 
    fontSize: 12, 
    fontWeight: '600' 
  },
});
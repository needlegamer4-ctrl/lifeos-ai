import React, { useState } from 'react';
import { Platform, SafeAreaView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

type TabKey = 'Home' | 'AI Assistant' | 'Planner' | 'Goals' | 'Profile';

const API_BASE_URL = process.env.EXPO_PUBLIC_API_URL || 'https://your-production-domain.run.app';

export default function MobileApp() {
  const [activeTab, setActiveTab] = useState<TabKey>('Home');

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.brand}>LIFEOS AI</Text>
        <Text style={styles.tagline}>Your Life. Your AI. Your Control.</Text>
      </View>

      <View style={styles.body}>
        <Text style={styles.heading}>{activeTab}</Text>
        <Text style={styles.subtext}>
          Connected backend endpoint: {API_BASE_URL}
        </Text>
        <Text style={styles.subtext}>
          Native store billing: {Platform.OS === 'ios' ? 'Apple StoreKit IAP' : 'Google Play Billing'}
        </Text>
      </View>

      <View style={styles.bottomBar}>
        {(['Home', 'AI Assistant', 'Planner', 'Goals', 'Profile'] as TabKey[]).map((tab) => {
          const active = activeTab === tab;
          return (
            <TouchableOpacity
              key={tab}
              onPress={() => setActiveTab(tab)}
              style={styles.tabButton}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
            >
              <Text style={[styles.tabLabel, active && styles.tabLabelActive]} numberOfLines={1}>
                {tab}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#060914' },
  header: { paddingHorizontal: 20, paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: '#1E293B' },
  brand: { color: '#FFFFFF', fontSize: 18, fontWeight: '700' },
  tagline: { color: '#94A3B8', fontSize: 12, marginTop: 2 },
  body: { flex: 1, padding: 20, gap: 10 },
  heading: { color: '#FFFFFF', fontSize: 22, fontWeight: '600' },
  subtext: { color: '#94A3B8', fontSize: 13 },
  bottomBar: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: '#1E293B',
    backgroundColor: '#080C1C',
    paddingVertical: 10,
  },
  tabButton: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 44 },
  tabLabel: { color: '#94A3B8', fontSize: 11, fontWeight: '500' },
  tabLabelActive: { color: '#38BDF8', fontWeight: '700' },
});

import React, { useMemo, useState, useEffect } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
} from 'react-native';
import { useTheme } from '../theme/ThemeContext';

/**
 * CategoryFilterBar: 2-level category filter bar for Register and Inventory.
 *
 * Requirements:
 * 1. Shows "All" plus Main categories.
 * 2. Tapping a main expands its subs and filters to all active descendants.
 * 3. Tapping a sub filters strictly to that sub.
 * 4. Tapping the active chip collapses/clears back to 'All'.
 * 5. Seamlessly combines with search queries.
 */
export default function CategoryFilterBar({
  categories = [],
  selectedCategoryId = 'All',
  onSelectCategory,
  onManageCategories,
  style,
}) {
  const { colors, isDark } = useTheme();

  // Extract main categories and map of main -> subs
  const { mainList, subsByMainId } = useMemo(() => {
    const mains = [];
    const subsMap = new Map();

    (categories || []).forEach((c) => {
      if (!c) return;
      if (typeof c === 'object') {
        if (!c.parent_id) {
          mains.push(c);
          if (Array.isArray(c.children)) {
            subsMap.set(String(c.id), c.children);
          }
        }
      }
    });

    (categories || []).forEach((c) => {
      if (c && typeof c === 'object' && c.parent_id) {
        const pId = String(c.parent_id);
        const existing = subsMap.get(pId) || [];
        if (!existing.some((s) => String(s.id) === String(c.id))) {
          subsMap.set(pId, [...existing, c]);
        }
      }
    });

    return { mainList: mains, subsByMainId: subsMap };
  }, [categories]);

  // Track which main is currently expanded
  const [expandedMainId, setExpandedMainId] = useState(null);

  // Sync expanded main if selectedCategoryId belongs to a sub or main
  useEffect(() => {
    if (selectedCategoryId === 'All' || !selectedCategoryId) {
      // Don't auto-collapse if user manually tapped a main
      return;
    }
    const selStr = String(selectedCategoryId);
    // Is it a main?
    if (mainList.some((m) => String(m.id) === selStr)) {
      setExpandedMainId(selStr);
      return;
    }
    // Is it a sub?
    for (const [mId, subs] of subsByMainId.entries()) {
      if (subs.some((s) => String(s.id) === selStr)) {
        setExpandedMainId(mId);
        return;
      }
    }
  }, [selectedCategoryId, mainList, subsByMainId]);

  const handleAllPress = () => {
    setExpandedMainId(null);
    onSelectCategory('All');
  };

  const handleMainPress = (main) => {
    const mId = String(main.id);
    const subs = subsByMainId.get(mId) || [];

    if (expandedMainId === mId && String(selectedCategoryId) === mId) {
      // Tapping active main again collapses and resets to All
      setExpandedMainId(null);
      onSelectCategory('All');
    } else {
      setExpandedMainId(mId);
      // Filter to this main and all its descendants
      onSelectCategory(main.id);
    }
  };

  const handleSubPress = (sub) => {
    const sId = String(sub.id);
    if (String(selectedCategoryId) === sId) {
      // Revert back to parent main
      onSelectCategory(expandedMainId ? Number(expandedMainId) : 'All');
    } else {
      onSelectCategory(sub.id);
    }
  };

  const currentSubs = expandedMainId ? subsByMainId.get(expandedMainId) || [] : [];

  return (
    <View style={[styles.container, style]}>
      {/* Level 1: All + Mains */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        nestedScrollEnabled={true}
        contentContainerStyle={styles.scrollContent}
      >
        <TouchableOpacity
          style={[
            styles.chip,
            { backgroundColor: colors.card, borderColor: colors.border },
            selectedCategoryId === 'All' && { backgroundColor: colors.primary, borderColor: colors.primary },
          ]}
          onPress={handleAllPress}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Filter by All categories"
        >
          <Text
            style={[
              styles.chipText,
              { color: colors.textSecondary },
              selectedCategoryId === 'All' && { color: colors.onPrimary, fontWeight: '800' },
            ]}
          >
            All
          </Text>
        </TouchableOpacity>

        {onManageCategories ? (
          <TouchableOpacity
            style={[
              styles.chip,
              { backgroundColor: colors.surfaceSubtle || '#F1F5F9', borderColor: colors.border },
            ]}
            onPress={onManageCategories}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Manage categories"
            testID="manage-categories-btn"
          >
            <Text style={[styles.chipText, { color: colors.primary, fontWeight: '700' }]}>
              ⚙️ Manage
            </Text>
          </TouchableOpacity>
        ) : null}

        {mainList.map((m) => {
          const mId = String(m.id);
          const isMainActive = String(selectedCategoryId) === mId;
          const isExpanded = expandedMainId === mId;
          const hasSubs = (subsByMainId.get(mId) || []).length > 0;
          const isChildActive = hasSubs && (subsByMainId.get(mId) || []).some((s) => String(s.id) === String(selectedCategoryId));

          const highlight = isMainActive || isChildActive;

          return (
            <TouchableOpacity
              key={mId}
              style={[
                styles.chip,
                { backgroundColor: colors.card, borderColor: colors.border },
                highlight && { backgroundColor: isMainActive ? colors.primary : (isDark ? '#1E293B' : '#E0F2FE'), borderColor: colors.primary },
              ]}
              onPress={() => handleMainPress(m)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`Filter by main category ${m.name}`}
            >
              <Text
                style={[
                  styles.chipText,
                  { color: colors.textSecondary },
                  highlight && { color: isMainActive ? colors.onPrimary : colors.primary, fontWeight: '800' },
                ]}
              >
                {m.name} {hasSubs ? (isExpanded ? '▾' : '▸') : ''}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* Level 2: Subcategories of Expanded Main */}
      {currentSubs.length > 0 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          nestedScrollEnabled={true}
          contentContainerStyle={[styles.scrollContent, styles.subScrollContent]}
        >
          {currentSubs.map((s) => {
            const sId = String(s.id);
            const isSubActive = String(selectedCategoryId) === sId;

            return (
              <TouchableOpacity
                key={sId}
                style={[
                  styles.subChip,
                  {
                    backgroundColor: isSubActive ? colors.primary : (isDark ? '#1E293B' : '#F1F5F9'),
                    borderColor: isSubActive ? colors.primary : colors.border,
                  },
                ]}
                onPress={() => handleSubPress(s)}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={`Filter by subcategory ${s.name}`}
              >
                <Text
                  style={[
                    styles.subChipText,
                    { color: isSubActive ? colors.onPrimary : colors.textSecondary },
                    isSubActive && { fontWeight: '800' },
                  ]}
                >
                  ↳ {s.name}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingVertical: 4,
  },
  scrollContent: {
    paddingHorizontal: 16,
    gap: 8,
    alignItems: 'center',
  },
  subScrollContent: {
    marginTop: 6,
    paddingLeft: 24,
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20,
    borderWidth: 1,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '600',
  },
  subChip: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 16,
    borderWidth: 1,
  },
  subChipText: {
    fontSize: 12,
    fontWeight: '600',
  },
});

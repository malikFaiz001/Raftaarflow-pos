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
 * CategoryChipSelector: 2-level category selection chips for New Product / Edit Product.
 *
 * Requirements:
 * 1. Main category chips row with "+ Add Category" button.
 * 2. Tapping a main reveals its sub chips directly below.
 * 3. Product saves under chosen sub, or main if none.
 * 4. Tapping active sub clears sub (reverts to main).
 * 5. Tapping active main deselects.
 */
export default function CategoryChipSelector({
  categories = [],
  selectedCategoryId = '',
  onSelectCategory,
  onAddNewCategory,
}) {
  const { colors, isDark } = useTheme();

  // Extract mains and subs map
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
      if (c && typeof c === 'object' && catParentId(c)) {
        const pId = String(catParentId(c));
        const existing = subsMap.get(pId) || [];
        if (!existing.some((s) => String(s.id) === String(c.id))) {
          subsMap.set(pId, [...existing, c]);
        }
      }
    });

    function catParentId(cat) {
      return cat.parent_id || (cat.parent && cat.parent.id);
    }

    return { mainList: mains, subsByMainId: subsMap };
  }, [categories]);

  // Track which main is actively expanded in the selector
  const [activeMainId, setActiveMainId] = useState(null);

  // Sync active main with selectedCategoryId (if product already has a category assigned)
  useEffect(() => {
    if (!selectedCategoryId) {
      return;
    }
    const selStr = String(selectedCategoryId);
    // Is it a main?
    if (mainList.some((m) => String(m.id) === selStr)) {
      setActiveMainId(selStr);
      return;
    }
    // Is it a sub?
    for (const [mId, subs] of subsByMainId.entries()) {
      if (subs.some((s) => String(s.id) === selStr)) {
        setActiveMainId(mId);
        return;
      }
    }
  }, [selectedCategoryId, mainList, subsByMainId]);

  const handleMainPress = (main) => {
    const mId = String(main.id);
    if (activeMainId === mId && String(selectedCategoryId) === mId) {
      // Deselect main
      setActiveMainId(null);
      onSelectCategory('');
    } else {
      setActiveMainId(mId);
      // Select main (saves under main if no sub selected)
      onSelectCategory(mId);
    }
  };

  const handleSubPress = (sub) => {
    const sId = String(sub.id);
    if (String(selectedCategoryId) === sId) {
      // Revert to parent main
      onSelectCategory(activeMainId || '');
    } else {
      // Select chosen sub
      onSelectCategory(sId);
    }
  };

  const currentSubs = activeMainId ? subsByMainId.get(activeMainId) || [] : [];

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <Text style={[styles.label, { color: colors.text }]}>Category *</Text>
        {onAddNewCategory && (
          <TouchableOpacity
            onPress={onAddNewCategory}
            style={[
              styles.addBtn,
              { backgroundColor: colors.surfaceSubtle, borderColor: colors.primary },
            ]}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Add New Category"
          >
            <Text style={[styles.addBtnText, { color: colors.primary }]}>+ Add Category</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Row 1: Main Category Chips */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll}>
        {mainList.map((m) => {
          const mId = String(m.id);
          const isMainActive = activeMainId === mId;
          const isSelected = String(selectedCategoryId) === mId;
          const hasSubs = (subsByMainId.get(mId) || []).length > 0;

          return (
            <TouchableOpacity
              key={mId}
              style={[
                styles.chip,
                { backgroundColor: colors.card, borderColor: colors.border },
                (isMainActive || isSelected) && {
                  backgroundColor: isSelected ? colors.primary : (isDark ? '#1E293B' : '#E0F2FE'),
                  borderColor: colors.primary,
                },
              ]}
              onPress={() => handleMainPress(m)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`Select main category ${m.name}`}
            >
              <Text
                style={[
                  styles.chipText,
                  { color: colors.textSecondary },
                  (isMainActive || isSelected) && {
                    color: isSelected ? colors.onPrimary : colors.primary,
                    fontWeight: '700',
                  },
                ]}
              >
                {m.name} {hasSubs ? (isMainActive ? '▾' : '▸') : ''}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* Row 2: Subcategory Chips directly below */}
      {currentSubs.length > 0 && (
        <View style={styles.subContainer}>
          <Text style={[styles.subHint, { color: colors.textSecondary }]}>Select Sub Category:</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.subChipScroll}>
            {currentSubs.map((s) => {
              const sId = String(s.id);
              const isSelected = String(selectedCategoryId) === sId;

              return (
                <TouchableOpacity
                  key={sId}
                  style={[
                    styles.subChip,
                    {
                      backgroundColor: isSelected ? colors.primary : (isDark ? '#1E293B' : '#F1F5F9'),
                      borderColor: isSelected ? colors.primary : colors.border,
                    },
                  ]}
                  onPress={() => handleSubPress(s)}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel={`Select subcategory ${s.name}`}
                >
                  <Text
                    style={[
                      styles.subChipText,
                      { color: isSelected ? colors.onPrimary : colors.textSecondary },
                      isSelected && { fontWeight: '700' },
                    ]}
                  >
                    ↳ {s.name}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginBottom: 12,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
    marginTop: 4,
  },
  label: {
    fontSize: 13,
    fontWeight: '700',
  },
  addBtn: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
  },
  addBtnText: {
    fontSize: 12,
    fontWeight: '800',
  },
  chipScroll: {
    marginBottom: 4,
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20,
    borderWidth: 1,
    marginRight: 8,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '600',
  },
  subContainer: {
    marginTop: 6,
    paddingLeft: 8,
  },
  subHint: {
    fontSize: 11,
    fontWeight: '700',
    marginBottom: 4,
  },
  subChipScroll: {
    marginBottom: 4,
  },
  subChip: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 16,
    borderWidth: 1,
    marginRight: 8,
  },
  subChipText: {
    fontSize: 12,
    fontWeight: '600',
  },
});

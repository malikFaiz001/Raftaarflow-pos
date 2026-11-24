import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  StyleSheet,
  Platform,
  ScrollView,
  KeyboardAvoidingView,
} from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { categoryService } from '../services/api';
import { mapApiError } from '../services/apiError';
import { offlineDb } from '../services/offlineDb';
import { InlineFieldValidation } from './states';

/**
 * AddCategoryModal: Combobox typeahead modal for Main Category and Sub Category.
 *
 * Supports:
 * 1. Typeahead substring matching (case/whitespace-insensitive, Urdu-safe).
 * 2. Picking an existing category reuses it.
 * 3. Non-matching query offers "Create 'xyz'" option.
 * 4. Sub Category field scoped to chosen main category.
 * 5. Atomic POST /categories/resolve execution.
 * 6. Explicit offline error when disconnected.
 */
export default function AddCategoryModal({
  visible,
  onClose,
  onSuccess,
  existingCategories = [],
}) {
  const { colors, isDark } = useTheme();
  const [mainCategory, setMainCategory] = useState('');
  const [subCategory, setSubCategory] = useState('');
  const [showMainDropdown, setShowMainDropdown] = useState(false);
  const [showSubDropdown, setShowSubDropdown] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const subInputRef = useRef(null);

  // Whitespace normalization helper
  const cleanWhitespace = (str) => (str || '').replace(/\s+/g, ' ').trim();

  // Reset form state on open/close
  useEffect(() => {
    if (visible) {
      setMainCategory('');
      setSubCategory('');
      setShowMainDropdown(false);
      setShowSubDropdown(false);
      setErrorMsg('');
      setIsSaving(false);
    }
  }, [visible]);

  // Extract main categories and subcategories mapping from existingCategories
  const { mainList, subsByMainId } = useMemo(() => {
    const mains = [];
    const subsMap = new Map();

    (existingCategories || []).forEach((cat) => {
      if (!cat) return;
      if (typeof cat === 'object') {
        if (!cat.parent_id) {
          mains.push(cat);
          if (Array.isArray(cat.children)) {
            subsMap.set(cat.id, cat.children);
          }
        }
      } else if (typeof cat === 'string') {
        const parts = cat.split(' > ');
        const mainName = parts[0].trim();
        if (!mains.some((m) => m.name === mainName)) {
          mains.push({ id: mainName, name: mainName });
        }
        if (parts.length > 1) {
          const subName = parts[1].trim();
          const existing = subsMap.get(mainName) || [];
          if (!existing.some((s) => s.name === subName)) {
            subsMap.set(mainName, [...existing, { id: cat, name: subName }]);
          }
        }
      }
    });

    // Also index flat categories with parent_id
    (existingCategories || []).forEach((cat) => {
      if (cat && typeof cat === 'object' && cat.parent_id) {
        const existingSubs = subsMap.get(cat.parent_id) || [];
        if (!existingSubs.some((s) => s.id === cat.id)) {
          subsMap.set(cat.parent_id, [...existingSubs, cat]);
        }
      }
    });

    return { mainList: mains, subsByMainId: subsMap };
  }, [existingCategories]);

  // Currently selected main category object
  const selectedMainObj = useMemo(() => {
    const q = cleanWhitespace(mainCategory).toLowerCase();
    if (!q) return null;
    return mainList.find((m) => cleanWhitespace(m.name).toLowerCase() === q) || null;
  }, [mainList, mainCategory]);

  // Filter matching main categories
  const matchingMains = useMemo(() => {
    const q = cleanWhitespace(mainCategory).toLowerCase();
    if (!q) return mainList.slice(0, 6);
    return mainList.filter((m) => cleanWhitespace(m.name).toLowerCase().includes(q)).slice(0, 6);
  }, [mainList, mainCategory]);

  const exactMainMatch = useMemo(() => {
    const q = cleanWhitespace(mainCategory).toLowerCase();
    return mainList.some((m) => cleanWhitespace(m.name).toLowerCase() === q);
  }, [mainList, mainCategory]);

  // Available subcategories under chosen main
  const availableSubs = useMemo(() => {
    if (!selectedMainObj) return [];
    return subsByMainId.get(selectedMainObj.id) || [];
  }, [selectedMainObj, subsByMainId]);

  // Filter matching subcategories
  const matchingSubs = useMemo(() => {
    const q = cleanWhitespace(subCategory).toLowerCase();
    if (!q) return availableSubs.slice(0, 6);
    return availableSubs.filter((s) => cleanWhitespace(s.name).toLowerCase().includes(q)).slice(0, 6);
  }, [availableSubs, subCategory]);

  const exactSubMatch = useMemo(() => {
    const q = cleanWhitespace(subCategory).toLowerCase();
    return availableSubs.some((s) => cleanWhitespace(s.name).toLowerCase() === q);
  }, [availableSubs, subCategory]);

  const handleSelectMain = (name) => {
    setMainCategory(name);
    setShowMainDropdown(false);
    if (errorMsg) setErrorMsg('');
    setTimeout(() => subInputRef.current?.focus(), 100);
  };

  const handleSelectSub = (name) => {
    setSubCategory(name);
    setShowSubDropdown(false);
    if (errorMsg) setErrorMsg('');
  };

  // Duplicate combination check
  const checkDuplicate = (main, sub) => {
    const cleanMain = cleanWhitespace(main).toLowerCase();
    const cleanSub = cleanWhitespace(sub).toLowerCase();

    if (!cleanMain) return false;
    const targetComposite = cleanSub ? `${cleanMain} > ${cleanSub}` : cleanMain;

    return existingCategories.some((cat) => {
      if (!cat) return false;
      const name = typeof cat === 'object' ? cat.name : String(cat);
      const catTrimmed = cleanWhitespace(name).toLowerCase();

      if (catTrimmed === targetComposite) return true;

      if (typeof cat === 'object') {
        const catMain = cleanWhitespace(cat.main_category || (!cat.parent_id ? cat.name : '')).toLowerCase();
        const catSub = cleanWhitespace(cat.sub_category || (cat.parent_id ? cat.name : '')).toLowerCase();
        if (catMain && catMain === cleanMain && (cleanSub ? catSub === cleanSub : !catSub)) {
          return true;
        }
      }

      return false;
    });
  };

  const handleSave = async () => {
    const cleanMain = cleanWhitespace(mainCategory);
    const cleanSub = cleanWhitespace(subCategory);

    if (!cleanMain) {
      setErrorMsg('Main category name is required.');
      return;
    }

    if (checkDuplicate(cleanMain, cleanSub)) {
      setErrorMsg('This category combination already exists.');
      return;
    }

    // Check offline status
    const meta = offlineDb.getMetadata();
    if (meta && meta.isOnline === false) {
      setErrorMsg('Adding categories requires an active internet connection.');
      return;
    }

    setIsSaving(true);
    setErrorMsg('');

    try {
      const res = await categoryService.resolveCategory(cleanMain, cleanSub || undefined);
      const targetId = res?.target_id ?? res?.id;
      const mainObj = res?.main ?? (res?.main_category ? { id: targetId, name: res.main_category } : null);
      const subObj = res?.sub ?? (res?.sub_category ? { id: targetId, name: res.sub_category } : null);
      const mainName = mainObj?.name || res?.name || cleanMain;
      const subName = subObj?.name || (cleanSub || undefined);
      const fullName = subName ? `${mainName} > ${subName}` : mainName;

      if (onSuccess) {
        onSuccess({
          id: targetId,
          name: fullName,
          main_category: mainName,
          sub_category: subName,
          target_id: targetId,
          main: mainObj,
          sub: subObj,
        });
      }
      onClose();
    } catch (err) {
      const { userMessage } = mapApiError(err);
      setErrorMsg(userMessage);
    } finally {
      setIsSaving(false);
    }
  };

  const cardBg = isDark ? '#112031' : '#FFFFFF';
  const closeBtnBg = isDark ? '#1E293B' : '#F1F5F9';
  const cancelBtnBg = isDark ? '#1E293B' : '#F1F5F9';
  const cancelTextColor = isDark ? '#E2E8F0' : '#475569';
  const errorBoxBg = isDark ? '#2D1B22' : '#FEE2E2';

  return (
    <Modal
      visible={visible}
      animationType="fade"
      transparent
      onRequestClose={isSaving ? undefined : onClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{ flex: 1 }}
      >
        <View style={[styles.overlay, { backgroundColor: 'rgba(0, 0, 0, 0.65)' }]}>
          <View style={[styles.card, { backgroundColor: cardBg, borderColor: colors.border }]}>
            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ paddingBottom: 40 }}
              testID="add-category-form"
            >
            {/* Header */}
            <View style={styles.header}>
              <View>
                <Text style={[styles.eyebrow, { color: colors.primary }]}>INVENTORY SETUP</Text>
                <Text style={[styles.title, { color: colors.text }]}>Add Category</Text>
              </View>
              <TouchableOpacity
                onPress={onClose}
                disabled={isSaving}
                style={[styles.closeBtn, { backgroundColor: closeBtnBg }]}
                accessibilityRole="button"
                accessibilityLabel="Close"
              >
                <Text style={[styles.closeBtnText, { color: colors.textSecondary }]}>✕</Text>
              </TouchableOpacity>
            </View>

            {/* Inline Error Message */}
            <InlineFieldValidation error={errorMsg} />

            {/* Main Category Combobox */}
            <Text style={[styles.label, { color: colors.text }]}>Main Category *</Text>
            <View style={{ zIndex: 10 }}>
              <TextInput
                style={[
                  styles.input,
                  { backgroundColor: colors.input, borderColor: colors.border, color: colors.text },
                ]}
                placeholder="Type or select main (e.g. Grains, Beverages)"
                placeholderTextColor={colors.textSecondary}
                value={mainCategory}
                onChangeText={(t) => {
                  setMainCategory(t);
                  setShowMainDropdown(true);
                  if (errorMsg) setErrorMsg('');
                }}
                onFocus={() => setShowMainDropdown(true)}
                editable={!isSaving}
                autoFocus
                returnKeyType="next"
                onSubmitEditing={() => subInputRef.current?.focus()}
                blurOnSubmit={false}
                accessibilityLabel="Main Category Input"
              />

              {showMainDropdown && (
                <View
                  style={[
                    styles.dropdown,
                    {
                      backgroundColor: cardBg,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <ScrollView keyboardShouldPersistTaps="handled" nestedScrollEnabled style={{ maxHeight: 160 }}>
                    {matchingMains.map((m) => (
                      <TouchableOpacity
                        key={m.id}
                        style={[styles.dropdownItem, { borderBottomColor: colors.border }]}
                        onPress={() => handleSelectMain(m.name)}
                      >
                        <Text style={[styles.dropdownItemText, { color: colors.text }]}>📁 {m.name}</Text>
                      </TouchableOpacity>
                    ))}
                    {!exactMainMatch && cleanWhitespace(mainCategory).length > 0 && (
                      <TouchableOpacity
                        style={[styles.dropdownItem, { borderBottomColor: colors.border, backgroundColor: isDark ? '#1E293B' : '#F0FDF4' }]}
                        onPress={() => handleSelectMain(cleanWhitespace(mainCategory))}
                      >
                        <Text style={[styles.dropdownItemText, { color: colors.primary, fontWeight: '700' }]}>
                          + Create "{cleanWhitespace(mainCategory)}"
                        </Text>
                      </TouchableOpacity>
                    )}
                  </ScrollView>
                </View>
              )}
            </View>

            {/* Sub Category Combobox */}
            <Text style={[styles.label, { color: colors.text, marginTop: 12 }]}>
              Sub Category <Text style={{ color: colors.textMuted, fontWeight: '400' }}>(Optional)</Text>
            </Text>
            <View style={{ zIndex: 5 }}>
              <TextInput
                ref={subInputRef}
                style={[
                  styles.input,
                  { backgroundColor: colors.input, borderColor: colors.border, color: colors.text },
                ]}
                placeholder={
                  selectedMainObj
                    ? `Type or select sub under ${selectedMainObj.name}`
                    : 'Type sub category (e.g. Rice, Soda)'
                }
                placeholderTextColor={colors.textSecondary}
                value={subCategory}
                onChangeText={(t) => {
                  setSubCategory(t);
                  setShowSubDropdown(true);
                  if (errorMsg) setErrorMsg('');
                }}
                onFocus={() => setShowSubDropdown(true)}
                editable={!isSaving}
                returnKeyType="done"
                onSubmitEditing={handleSave}
                accessibilityLabel="Sub Category Input"
              />

              {showSubDropdown && (
                <View
                  style={[
                    styles.dropdown,
                    {
                      backgroundColor: cardBg,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <ScrollView keyboardShouldPersistTaps="handled" nestedScrollEnabled style={{ maxHeight: 160 }}>
                    {matchingSubs.map((s) => (
                      <TouchableOpacity
                        key={s.id}
                        style={[styles.dropdownItem, { borderBottomColor: colors.border }]}
                        onPress={() => handleSelectSub(s.name)}
                      >
                        <Text style={[styles.dropdownItemText, { color: colors.text }]}>↳ {s.name}</Text>
                      </TouchableOpacity>
                    ))}
                    {!exactSubMatch && cleanWhitespace(subCategory).length > 0 && (
                      <TouchableOpacity
                        style={[styles.dropdownItem, { borderBottomColor: colors.border, backgroundColor: isDark ? '#1E293B' : '#F0FDF4' }]}
                        onPress={() => handleSelectSub(cleanWhitespace(subCategory))}
                      >
                        <Text style={[styles.dropdownItemText, { color: colors.primary, fontWeight: '700' }]}>
                          + Create "{cleanWhitespace(subCategory)}"
                        </Text>
                      </TouchableOpacity>
                    )}
                  </ScrollView>
                </View>
              )}
            </View>

            {/* Action Buttons */}
            <View style={styles.actions}>
              <TouchableOpacity
                style={[styles.cancelBtn, { backgroundColor: cancelBtnBg }]}
                onPress={onClose}
                disabled={isSaving}
                accessibilityRole="button"
                accessibilityLabel="Cancel"
              >
                <Text style={[styles.cancelBtnText, { color: cancelTextColor }]}>Cancel</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.saveBtn,
                  { backgroundColor: colors.primary },
                  isSaving && { opacity: 0.7 },
                ]}
                onPress={handleSave}
                disabled={isSaving}
                accessibilityRole="button"
                accessibilityLabel="Save Category"
              >
                {isSaving ? (
                  <ActivityIndicator color={colors.onPrimary} size="small" />
                ) : (
                  <Text style={[styles.saveBtnText, { color: colors.onPrimary }]}>Save Category</Text>
                )}
              </TouchableOpacity>
            </View>
          </ScrollView>
        </View>
      </View>
    </KeyboardAvoidingView>
  </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  card: {
    width: '90%',
    maxWidth: 440,
    maxHeight: '85%',
    borderRadius: 20,
    borderWidth: 1,
    padding: 20,
    ...Platform.select({
      ios: { shadowColor: '#000', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.25, shadowRadius: 16 },
      android: { elevation: 10 },
    }),
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 16,
  },
  eyebrow: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.2,
    marginBottom: 2,
  },
  title: {
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
  closeBtnText: {
    fontSize: 14,
    fontWeight: '700',
  },
  errorBox: {
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 12,
  },
  errorText: {
    color: '#DC2626',
    fontSize: 13,
    fontWeight: '600',
  },
  label: {
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 6,
  },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
  },
  dropdown: {
    borderWidth: 1,
    borderRadius: 12,
    marginTop: 4,
    overflow: 'hidden',
    ...Platform.select({
      ios: { shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.15, shadowRadius: 8 },
      android: { elevation: 6 },
    }),
  },
  dropdownItem: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  dropdownItemText: {
    fontSize: 14,
    fontWeight: '600',
  },
  actions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 20,
  },
  cancelBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  cancelBtnText: {
    fontSize: 14,
    fontWeight: '700',
  },
  saveBtn: {
    flex: 1.4,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  saveBtnText: {
    fontSize: 14,
    fontWeight: '800',
  },
});

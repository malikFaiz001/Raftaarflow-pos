import React, { useState, useEffect, useRef } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  StyleSheet,
  Platform,
} from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { categoryService } from '../services/api';
import { mapApiError } from '../services/apiError';
import KeyboardAwareForm from './KeyboardAwareForm';

/**
 * AddCategoryModal: Reusable category creation modal with real-time
 * case-insensitive and whitespace-normalized duplicate validation for Main + Sub Category combinations.
 *
 * @param {object} props
 * @param {boolean} props.visible
 * @param {() => void} props.onClose
 * @param {(newCategory: any) => void} [props.onSuccess]
 * @param {any[]} [props.existingCategories]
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
  const [errorMsg, setErrorMsg] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const subInputRef = useRef(null);

  // Reset form state whenever modal opens or closes
  useEffect(() => {
    if (visible) {
      setMainCategory('');
      setSubCategory('');
      setErrorMsg('');
      setIsSaving(false);
    }
  }, [visible]);

  // Whitespace normalization: collapses multiple internal spaces and trims
  const cleanWhitespace = (str) => (str || '').replace(/\s+/g, ' ').trim();

  // Case-insensitive and whitespace-normalized duplicate check
  const checkDuplicate = (main, sub) => {
    const cleanMain = cleanWhitespace(main).toLowerCase();
    const cleanSub = cleanWhitespace(sub).toLowerCase();

    if (!cleanMain) return false;

    const targetComposite = cleanSub ? `${cleanMain} > ${cleanSub}` : cleanMain;

    return existingCategories.some((cat) => {
      const name = typeof cat === 'object' ? cat.name : String(cat);
      const catTrimmed = cleanWhitespace(name).toLowerCase();

      // Check direct name match (e.g. "beverages" or "beverages > water")
      if (catTrimmed === targetComposite) return true;

      // Also check structured main/sub if available on the object
      if (typeof cat === 'object' && cat.main_category) {
        const catMain = cleanWhitespace(cat.main_category).toLowerCase();
        const catSub = cleanWhitespace(cat.sub_category).toLowerCase();
        if (catMain === cleanMain && catSub === cleanSub) return true;
      }

      return false;
    });
  };

  const handleMainChange = (text) => {
    setMainCategory(text);
    if (errorMsg) setErrorMsg('');
  };

  const handleSubChange = (text) => {
    setSubCategory(text);
    if (errorMsg) setErrorMsg('');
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

    setIsSaving(true);
    setErrorMsg('');

    try {
      const created = await categoryService.createCategory({
        main_category: cleanMain,
        sub_category: cleanSub || undefined,
      });

      if (onSuccess) {
        onSuccess(created);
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
      <View style={[styles.overlay, { backgroundColor: 'rgba(0, 0, 0, 0.65)' }]}>
        <View
          style={[
            styles.card,
            { backgroundColor: cardBg, borderColor: colors.border },
          ]}
        >
          <KeyboardAwareForm
            contentContainerStyle={{ paddingBottom: 8 }}
            testID="add-category-form"
          >
            {/* Header */}
            <View style={styles.header}>
              <View>
                <Text style={[styles.eyebrow, { color: colors.primary }]}>INVENTORY SETUP</Text>
                <Text style={[styles.title, { color: colors.text }]}>Add New Category</Text>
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
            {errorMsg ? (
              <View style={[styles.errorBox, { backgroundColor: errorBoxBg }]}>
                <Text style={styles.errorText}>{errorMsg}</Text>
              </View>
            ) : null}

            {/* Main Category Input */}
            <Text style={[styles.label, { color: colors.text }]}>Main Category Name *</Text>
            <TextInput
              style={[
                styles.input,
                { backgroundColor: colors.input, borderColor: colors.border, color: colors.text },
              ]}
              placeholder="e.g. Beverages, Electronics, Snacks"
              placeholderTextColor={colors.textSecondary}
              value={mainCategory}
              onChangeText={handleMainChange}
              editable={!isSaving}
              autoFocus
              returnKeyType="next"
              onSubmitEditing={() => subInputRef.current?.focus()}
              blurOnSubmit={false}
            />

            {/* Sub Category Input */}
            <Text style={[styles.label, { color: colors.text, marginTop: 12 }]}>
              Sub Category Name <Text style={{ color: colors.textMuted, fontWeight: '400' }}>(Optional)</Text>
            </Text>
            <TextInput
              ref={subInputRef}
              style={[
                styles.input,
                { backgroundColor: colors.input, borderColor: colors.border, color: colors.text },
              ]}
              placeholder="e.g. Water, Soda, Cables (Optional)"
              placeholderTextColor={colors.textSecondary}
              value={subCategory}
              onChangeText={handleSubChange}
              editable={!isSaving}
              returnKeyType="done"
              onSubmitEditing={handleSave}
            />

            {/* Action Buttons */}
            <View style={styles.actions}>
              <TouchableOpacity
                style={[styles.cancelBtn, { backgroundColor: cancelBtnBg }]}
                onPress={onClose}
                disabled={isSaving}
                accessibilityRole="button"
                accessibilityLabel="Cancel"
              >
                <Text style={[styles.cancelBtnText, { color: cancelTextColor }]}>
                  Cancel
                </Text>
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
                  <Text style={[styles.saveBtnText, { color: colors.onPrimary }]}>
                    Save Category
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </KeyboardAwareForm>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    borderRadius: 20,
    padding: 24,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 8,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 16,
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1,
    marginBottom: 4,
  },
  title: {
    fontSize: 18,
    fontWeight: '800',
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
    fontSize: 13,
    fontWeight: '600',
    color: '#EF4444',
  },
  label: {
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 6,
  },
  input: {
    height: 48,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    fontSize: 15,
  },
  actions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 24,
  },
  cancelBtn: {
    flex: 1,
    height: 48,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  cancelBtnText: {
    fontSize: 15,
    fontWeight: '700',
  },
  saveBtn: {
    flex: 1.3,
    height: 48,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  saveBtnText: {
    fontSize: 15,
    fontWeight: '800',
  },
});

import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { categoryService } from '../services/api';
import { mapApiError } from '../services/apiError';
import { useTheme } from '../theme/ThemeContext';
import Toast from 'react-native-toast-message';
import ConfirmationModal from '../components/ConfirmationModal';
import AddCategoryModal from '../components/AddCategoryModal';

export default function CategoriesScreen() {
  const { colors, isDark } = useTheme();
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);

  // Add category modal
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);

  // Edit category modal state
  const [editModalVisible, setEditModalVisible] = useState(false);
  const [editingCategory, setEditingCategory] = useState(null);
  const [editName, setEditName] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  // Delete & Archive modal state
  const [categoryPendingAction, setCategoryPendingAction] = useState(null);
  const [actionType, setActionType] = useState('delete'); // 'delete' | 'archive'
  const [isActionInProgress, setIsActionInProgress] = useState(false);

  const loadCategories = useCallback(async () => {
    try {
      const data = await categoryService.getCategories({ tree: true });
      setCategories(data);
    } catch (e) {
      Toast.show({ type: 'error', text1: 'Error', text2: mapApiError(e).userMessage });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCategories();
  }, [loadCategories]);

  const openEditModal = (cat) => {
    setEditingCategory(cat);
    setEditName(cat.name);
    setEditModalVisible(true);
  };

  const handleSaveEdit = async () => {
    if (!editName.trim() || !editingCategory) return;
    setIsSaving(true);
    try {
      await categoryService.updateCategory(editingCategory.id, editName.trim());
      Toast.show({ type: 'success', text1: 'Category Updated', text2: `Renamed to "${editName.trim()}".` });
      setEditModalVisible(false);
      setEditingCategory(null);
      loadCategories();
    } catch (e) {
      Toast.show({ type: 'error', text1: 'Update Failed', text2: mapApiError(e).userMessage });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteRequest = (cat) => {
    const hasSubs = Array.isArray(cat.children) && cat.children.length > 0;
    if (hasSubs) {
      // Main category with subs cannot be hard-deleted; offer archive instead
      setCategoryPendingAction(cat);
      setActionType('archive');
    } else {
      setCategoryPendingAction(cat);
      setActionType('delete');
    }
  };

  const handleConfirmAction = async () => {
    if (!categoryPendingAction) return;
    setIsActionInProgress(true);
    try {
      if (actionType === 'delete') {
        try {
          await categoryService.deleteCategory(categoryPendingAction.id);
          Toast.show({ type: 'success', text1: 'Deleted', text2: `Category "${categoryPendingAction.name}" removed.` });
        } catch (err) {
          // If 409 Conflict (products assigned), switch to offering archive
          if (err?.response?.status === 409) {
            setActionType('archive');
            setIsActionInProgress(false);
            return;
          }
          throw err;
        }
      } else {
        // Archive category
        await categoryService.updateCategory(categoryPendingAction.id, {
          name: categoryPendingAction.name,
          is_active: false,
        });
        Toast.show({ type: 'success', text1: 'Archived', text2: `Category "${categoryPendingAction.name}" archived.` });
      }
      setCategoryPendingAction(null);
      loadCategories();
    } catch (e) {
      Toast.show({ type: 'error', text1: 'Action Failed', text2: mapApiError(e).userMessage });
    } finally {
      setIsActionInProgress(false);
    }
  };

  const renderCategoryTree = ({ item }) => {
    const subs = Array.isArray(item.children) ? item.children : [];
    const hasSubs = subs.length > 0;

    return (
      <View style={[styles.mainCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
        {/* Main Category Row */}
        <View style={styles.mainRow}>
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text style={{ fontSize: 16 }}>📁</Text>
              <Text style={[styles.mainName, { color: colors.text }]}>{item.name}</Text>
              {!item.is_active && (
                <View style={[styles.badge, { backgroundColor: '#FEE2E2' }]}>
                  <Text style={{ fontSize: 10, color: '#DC2626', fontWeight: '700' }}>ARCHIVED</Text>
                </View>
              )}
            </View>
            <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 2 }}>
              {hasSubs ? `${subs.length} subcategories` : 'Main category'}
            </Text>
          </View>

          <View style={styles.actions}>
            <TouchableOpacity
              style={[styles.actionBtn, { backgroundColor: colors.surfaceSubtle }]}
              onPress={() => openEditModal(item)}
              accessibilityLabel={`Edit ${item.name}`}
            >
              <Text style={[styles.actionBtnText, { color: colors.primary }]}>✏️ Edit</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.actionBtn, { backgroundColor: hasSubs ? '#FEF3C7' : '#FEF2F2' }]}
              onPress={() => handleDeleteRequest(item)}
              accessibilityLabel={hasSubs ? `Archive ${item.name}` : `Delete ${item.name}`}
            >
              <Text style={[styles.actionBtnText, { color: hasSubs ? '#D97706' : '#DC2626' }]}>
                {hasSubs ? '📦 Archive' : '🗑️ Delete'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Subcategories nested below */}
        {hasSubs && (
          <View style={[styles.subsContainer, { borderTopColor: colors.border }]}>
            {subs.map((sub) => (
              <View key={sub.id} style={styles.subRow}>
                <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text style={{ color: colors.textMuted, fontSize: 13 }}>↳</Text>
                  <Text style={[styles.subName, { color: colors.text }]}>{sub.name}</Text>
                  {!sub.is_active && (
                    <View style={[styles.badge, { backgroundColor: '#FEE2E2' }]}>
                      <Text style={{ fontSize: 9, color: '#DC2626', fontWeight: '700' }}>ARCHIVED</Text>
                    </View>
                  )}
                </View>

                <View style={styles.actions}>
                  <TouchableOpacity
                    style={[styles.smallBtn, { backgroundColor: colors.surfaceSubtle }]}
                    onPress={() => openEditModal(sub)}
                    accessibilityLabel={`Edit ${sub.name}`}
                  >
                    <Text style={{ fontSize: 11, color: colors.primary, fontWeight: '700' }}>✏️</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.smallBtn, { backgroundColor: '#FEF2F2' }]}
                    onPress={() => handleDeleteRequest(sub)}
                    accessibilityLabel={`Delete ${sub.name}`}
                  >
                    <Text style={{ fontSize: 11, color: '#DC2626', fontWeight: '700' }}>🗑️</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))}
          </View>
        )}
      </View>
    );
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]} edges={['top']}>
      {/* Header */}
      <View style={[styles.header, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <View>
          <Text style={[styles.title, { color: colors.text }]}>Category Hierarchy</Text>
          <Text style={{ fontSize: 12, color: colors.textSecondary }}>2-Level Categories (Main → Sub)</Text>
        </View>
        <TouchableOpacity
          style={[styles.addBtn, { backgroundColor: colors.primary }]}
          onPress={() => setIsAddModalOpen(true)}
          accessibilityLabel="Add New Category"
        >
          <Text style={styles.addBtnText}>+ Add Category</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.contentContainer}>
        {loading ? (
          <ActivityIndicator style={{ marginTop: 40 }} color={colors.primary} />
        ) : (
          <FlatList
            data={categories}
            keyExtractor={(item) => String(item.id)}
            renderItem={renderCategoryTree}
            contentContainerStyle={styles.list}
            showsVerticalScrollIndicator={false}
            ListEmptyComponent={
              <Text style={[styles.emptyText, { color: colors.textMuted }]}>
                No categories found. Tap "+ Add Category" to create your first hierarchy!
              </Text>
            }
          />
        )}
      </View>

      {/* Add Category Modal (Combobox) */}
      <AddCategoryModal
        visible={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        onSuccess={() => {
          Toast.show({ type: 'success', text1: 'Category Created', text2: 'Category hierarchy updated.' });
          loadCategories();
        }}
        existingCategories={categories}
      />

      {/* Edit Category Modal */}
      <Modal visible={editModalVisible} animationType="fade" transparent>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={[styles.modalBg, { backgroundColor: colors.modalOverlay || 'rgba(15,23,42,0.5)' }]}
        >
          <View style={[styles.modalContent, { backgroundColor: colors.card, borderColor: colors.cardBorder, borderWidth: 1 }]}>
            <Text style={[styles.modalTitle, { color: colors.text }]}>Edit Category Name</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.input, borderColor: colors.border, color: colors.text }]}
              placeholder="e.g. Beverages"
              placeholderTextColor={colors.textSecondary}
              value={editName}
              onChangeText={setEditName}
              autoFocus
            />
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.modalBtn, styles.cancelBtn, { backgroundColor: colors.surfaceSubtle }]}
                onPress={() => setEditModalVisible(false)}
                disabled={isSaving}
              >
                <Text style={[styles.cancelText, { color: colors.textSecondary }]}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtn, styles.saveBtn, { backgroundColor: colors.primary }, isSaving && { opacity: 0.7 }]}
                onPress={handleSaveEdit}
                disabled={isSaving}
              >
                <Text style={styles.saveText}>{isSaving ? 'Saving...' : 'Save'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Confirmation Modal (Delete or Archive) */}
      <ConfirmationModal
        visible={!!categoryPendingAction}
        title={actionType === 'archive' ? 'Archive Category' : 'Delete Category'}
        message={
          categoryPendingAction
            ? actionType === 'archive'
              ? `"${categoryPendingAction.name}" has subcategories or products assigned to it and cannot be hard-deleted. Would you like to archive it instead? Past records will remain safe.`
              : `Are you sure you want to permanently delete "${categoryPendingAction.name}"?`
            : ''
        }
        confirmLabel={actionType === 'archive' ? 'Archive' : 'Delete'}
        variant={actionType === 'archive' ? 'primary' : 'destructive'}
        isConfirming={isActionInProgress}
        onCancel={() => setCategoryPendingAction(null)}
        onConfirm={handleConfirmAction}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    borderBottomWidth: 1,
  },
  title: { fontSize: 20, fontWeight: '800' },
  addBtn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10 },
  addBtnText: { color: '#FFF', fontSize: 13, fontWeight: '700' },
  contentContainer: { flex: 1 },
  list: { padding: 16, gap: 12 },
  mainCard: {
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  mainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  mainName: { fontSize: 16, fontWeight: '800' },
  badge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  subsContainer: {
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    gap: 8,
  },
  subRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 12,
  },
  subName: { fontSize: 14, fontWeight: '600' },
  actions: { flexDirection: 'row', gap: 6 },
  actionBtn: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8 },
  actionBtnText: { fontSize: 12, fontWeight: '700' },
  smallBtn: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 },
  emptyText: { textAlign: 'center', marginTop: 40, fontSize: 14 },

  // Edit Modal
  modalBg: { flex: 1, justifyContent: 'center', padding: 20 },
  modalContent: { borderRadius: 20, padding: 20 },
  modalTitle: { fontSize: 18, fontWeight: '800', marginBottom: 14 },
  input: { borderWidth: 1, borderRadius: 12, padding: 14, fontSize: 15, marginBottom: 16 },
  modalActions: { flexDirection: 'row', gap: 12 },
  modalBtn: { flex: 1, paddingVertical: 12, borderRadius: 12, alignItems: 'center' },
  cancelBtn: {},
  saveBtn: {},
  cancelText: { fontSize: 14, fontWeight: '700' },
  saveText: { fontSize: 14, fontWeight: '800', color: '#FFF' },
});

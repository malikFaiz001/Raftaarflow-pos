import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator, FlatList, Modal, StyleSheet,
  Text, TextInput, TouchableOpacity, View, KeyboardAvoidingView, Platform
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { categoryService } from '../services/api';
import { mapApiError } from '../services/apiError';
import { useTheme } from '../theme/ThemeContext';
import Toast from 'react-native-toast-message';
import ConfirmationModal from '../components/ConfirmationModal';

export default function CategoriesScreen() {
  const { colors } = useTheme();
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  
  // Modal state
  const [modalVisible, setModalVisible] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [categoryName, setCategoryName] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [categoryPendingDeletion, setCategoryPendingDeletion] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const loadCategories = useCallback(async () => {
    try {
      const data = await categoryService.getCategories();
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

  const openAddModal = () => {
    setEditingId(null);
    setCategoryName('');
    setModalVisible(true);
  };

  const openEditModal = (category) => {
    setEditingId(category.id);
    setCategoryName(category.name);
    setModalVisible(true);
  };

  const handleSave = async () => {
    if (!categoryName.trim()) return;
    setIsSaving(true);
    try {
      if (editingId) {
        await categoryService.updateCategory(editingId, categoryName.trim());
      } else {
        await categoryService.createCategory(categoryName.trim());
      }
      setModalVisible(false);
      loadCategories();
    } catch (e) {
      Toast.show({ type: 'error', text1: 'Error', text2: mapApiError(e).userMessage });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = (category) => {
    setCategoryPendingDeletion(category);
  };

  const confirmDelete = async () => {
    if (!categoryPendingDeletion) return;
    setIsDeleting(true);
    try {
      await categoryService.deleteCategory(categoryPendingDeletion.id);
      setCategoryPendingDeletion(null);
      loadCategories();
    } catch (e) {
      Toast.show({ type: 'error', text1: 'Error', text2: mapApiError(e).userMessage });
    } finally {
      setIsDeleting(false);
    }
  };

  const renderItem = ({ item }) => (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
      <Text style={[styles.cardName, { color: colors.text }]}>{item.name}</Text>
      <View style={styles.actions}>
        <TouchableOpacity style={[styles.editBtn, { backgroundColor: colors.surfaceSubtle }]} onPress={() => openEditModal(item)}>
          <Text style={[styles.editText, { color: colors.primary }]}>✏️ Edit</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.deleteBtn, { backgroundColor: colors.dangerLight }]} onPress={() => handleDelete(item)}>
          <Text style={[styles.deleteText, { color: colors.danger }]}>🗑️ Delete</Text>
        </TouchableOpacity>
      </View>
    </View>
  );

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]} edges={['top']}>
      <View style={[styles.header, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <Text style={[styles.title, { color: colors.text }]}>Categories</Text>
        <TouchableOpacity style={[styles.addBtn, { backgroundColor: colors.primary }]} onPress={openAddModal}>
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
            renderItem={renderItem}
            contentContainerStyle={styles.list}
            showsVerticalScrollIndicator={false}
            ListEmptyComponent={<Text style={[styles.emptyText, { color: colors.textMuted }]}>No categories found. Add one!</Text>}
          />
        )}
      </View>

      {/* Add / Edit Modal */}
      <Modal visible={modalVisible} animationType="fade" transparent>
        <KeyboardAvoidingView 
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'} 
          style={[styles.modalBg, { backgroundColor: colors.modalOverlay }]}>
          <View style={[styles.modalContent, { backgroundColor: colors.card, borderColor: colors.cardBorder, borderWidth: 1 }]}>
            <Text style={[styles.modalTitle, { color: colors.text }]}>
              {editingId ? 'Edit Category' : 'New Category'}
            </Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.inputBg, borderColor: colors.inputBorder, color: colors.text }]}
              placeholder="e.g. Electronics"
              placeholderTextColor={colors.textMuted}
              value={categoryName}
              onChangeText={setCategoryName}
              autoFocus
            />
            <View style={styles.modalActions}>
              <TouchableOpacity 
                style={[styles.modalBtn, styles.cancelBtn, { backgroundColor: colors.surfaceSubtle }]} 
                onPress={() => setModalVisible(false)}
                disabled={isSaving}>
                <Text style={[styles.cancelText, { color: colors.textSecondary }]}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity 
                style={[styles.modalBtn, styles.saveBtn, { backgroundColor: colors.primary }, isSaving && { opacity: 0.7 }]} 
                onPress={handleSave}
                disabled={isSaving}>
                <Text style={styles.saveText}>{isSaving ? 'Saving...' : 'Save'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
      <ConfirmationModal
        visible={!!categoryPendingDeletion}
        title="Delete Category"
        message={categoryPendingDeletion ? `Are you sure you want to delete "${categoryPendingDeletion.name}"?` : ''}
        confirmLabel="Delete"
        variant="destructive"
        isConfirming={isDeleting}
        onCancel={() => setCategoryPendingDeletion(null)}
        onConfirm={confirmDelete}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F8FAFC' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16, backgroundColor: '#FFF', borderBottomWidth: 1, borderBottomColor: '#E2E8F0' },
  title: { fontSize: 22, fontWeight: '800', color: '#0F172A' },
  addBtn: { backgroundColor: '#10A37F', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10 },
  addBtnText: { color: '#FFF', fontSize: 13, fontWeight: '700' },
  contentContainer: { flex: 1 },
  list: { padding: 16, gap: 12 },
  card: { backgroundColor: '#FFF', padding: 16, borderRadius: 14, borderWidth: 1, borderColor: '#E2E8F0', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cardName: { fontSize: 16, fontWeight: '700', color: '#0F172A', flex: 1 },
  actions: { flexDirection: 'row', gap: 8 },
  editBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, backgroundColor: '#ECFDF5' },
  editText: { fontSize: 12, fontWeight: '600', color: '#10A37F' },
  deleteBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, backgroundColor: '#FEF2F2' },
  deleteText: { fontSize: 12, fontWeight: '600', color: '#DC2626' },
  emptyText: { textAlign: 'center', marginTop: 40, color: '#94A3B8', fontSize: 14 },
  
  // Modal
  modalBg: { flex: 1, backgroundColor: 'rgba(15,23,42,0.5)', justifyContent: 'center', padding: 20 },
  modalContent: { backgroundColor: '#FFF', borderRadius: 20, padding: 24 },
  modalTitle: { fontSize: 20, fontWeight: '800', color: '#0F172A', marginBottom: 16 },
  input: { backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 12, padding: 16, fontSize: 15, marginBottom: 20 },
  modalActions: { flexDirection: 'row', gap: 12 },
  modalBtn: { flex: 1, paddingVertical: 14, borderRadius: 12, alignItems: 'center' },
  cancelBtn: { backgroundColor: '#F1F5F9' },
  saveBtn: { backgroundColor: '#10A37F' },
  cancelText: { fontSize: 14, fontWeight: '700', color: '#475569' },
  saveText: { fontSize: 14, fontWeight: '700', color: '#FFF' },
});

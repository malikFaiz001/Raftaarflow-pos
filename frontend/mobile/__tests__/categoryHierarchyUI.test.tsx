import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { TextInput, TouchableOpacity, Text } from 'react-native';
import AddCategoryModal from '../src/components/AddCategoryModal';
import CategoryFilterBar from '../src/components/CategoryFilterBar';
import CategoryChipSelector from '../src/components/CategoryChipSelector';
import { categoryService } from '../src/services/api';
import { offlineDb } from '../src/services/offlineDb';

const mockResolveCategory = jest.fn();

jest.mock('../src/services/api', () => ({
  categoryService: {
    resolveCategory: (...args: any[]) => mockResolveCategory(...args),
  },
  mapApiError: jest.fn((err) => ({ userMessage: err?.message || 'Error occurred' })),
}));

jest.mock('../src/theme/ThemeContext', () => ({
  useTheme: () => ({
    colors: {
      primary: '#10A37F',
      onPrimary: '#FFFFFF',
      text: '#0F172A',
      textSecondary: '#64748B',
      textMuted: '#94A3B8',
      card: '#FFFFFF',
      border: '#E2E8F0',
      surfaceSubtle: '#F8FAFC',
      input: '#F8FAFC',
    },
    isDark: false,
  }),
}));

describe('Checkpoint 4: Category Hierarchy UI Tests', () => {
  const mockCategories = [
    {
      id: 10,
      name: 'Beverages',
      parent_id: null,
      children: [
        { id: 101, name: 'Softdrinks', parent_id: 10 },
        { id: 102, name: 'Juices', parent_id: 10 },
      ],
    },
    {
      id: 20,
      name: 'Bakery',
      parent_id: null,
      children: [
        { id: 201, name: 'Biscuits', parent_id: 20 },
      ],
    },
    {
      id: 30,
      name: 'مشروبات',
      parent_id: null,
      children: [
        { id: 301, name: 'جوس', parent_id: 30 },
      ],
    },
  ];

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(offlineDb, 'getMetadata').mockReturnValue({ isOnline: true } as any);
  });

  describe('AddCategoryModal Combobox', () => {
    test('Shows matching existing main categories case/whitespace-insensitively and Urdu-safe', () => {
      let renderer: ReactTestRenderer.ReactTestRenderer;
      act(() => {
        renderer = ReactTestRenderer.create(
          <AddCategoryModal
            visible={true}
            onClose={jest.fn()}
            onSuccess={jest.fn()}
            existingCategories={mockCategories}
          />
        );
      });

      const inputs = renderer!.root.findAllByType(TextInput);
      act(() => {
        inputs[0].props.onChangeText('  bev  ');
      });

      const texts = renderer!.root.findAllByType(Text);
      const hasBeverages = texts.some((t) => t.props.children?.toString().includes('Beverages'));
      expect(hasBeverages).toBe(true);

      // Urdu query
      act(() => {
        inputs[0].props.onChangeText('مشر');
      });
      const textsUrdu = renderer!.root.findAllByType(Text);
      const hasUrdu = textsUrdu.some((t) => t.props.children?.toString().includes('مشروبات'));
      expect(hasUrdu).toBe(true);
    });

    test('Non-matching query shows "+ Create" option; existing exact match does not duplicate', () => {
      let renderer: ReactTestRenderer.ReactTestRenderer;
      act(() => {
        renderer = ReactTestRenderer.create(
          <AddCategoryModal
            visible={true}
            onClose={jest.fn()}
            onSuccess={jest.fn()}
            existingCategories={mockCategories}
          />
        );
      });

      const inputs = renderer!.root.findAllByType(TextInput);

      // Type existing main
      act(() => {
        inputs[0].props.onChangeText('Beverages');
      });
      let texts = renderer!.root.findAllByType(Text);
      let createOption = texts.find((t) =>
        [].concat(t.props.children).join('').includes('+ Create "Beverages"')
      );
      expect(createOption).toBeUndefined();

      // Type new main
      act(() => {
        inputs[0].props.onChangeText('Dairy Products');
      });
      texts = renderer!.root.findAllByType(Text);
      createOption = texts.find((t) =>
        [].concat(t.props.children).join('').includes('+ Create "Dairy Products"')
      );
      expect(createOption).toBeDefined();
    });

    test('Sub Category is scoped to chosen main category', () => {
      let renderer: ReactTestRenderer.ReactTestRenderer;
      act(() => {
        renderer = ReactTestRenderer.create(
          <AddCategoryModal
            visible={true}
            onClose={jest.fn()}
            onSuccess={jest.fn()}
            existingCategories={mockCategories}
          />
        );
      });

      const inputs = renderer!.root.findAllByType(TextInput);
      act(() => {
        inputs[0].props.onChangeText('Beverages');
      });

      // Press Beverages suggestion
      const touchables = renderer!.root.findAllByType(TouchableOpacity);
      const bevBtn = touchables.find((btn) => {
        const txt = btn.findAllByType(Text);
        return txt.some((t) => t.props.children?.toString().includes('Beverages'));
      });
      expect(bevBtn).toBeDefined();
      act(() => {
        bevBtn!.props.onPress();
      });

      // Type in sub category
      act(() => {
        inputs[1].props.onChangeText('soft');
      });

      const texts = renderer!.root.findAllByType(Text);
      const hasSoft = texts.some((t) => t.props.children?.toString().includes('Softdrinks'));
      expect(hasSoft).toBe(true);
    });

    test('Calls resolveCategory on Save and triggers onSuccess with target_id', async () => {
      const onSuccessMock = jest.fn();
      const onCloseMock = jest.fn();

      mockResolveCategory.mockResolvedValueOnce({
        main: { id: 10, name: 'Beverages', parent_id: null },
        sub: { id: 101, name: 'Softdrinks', parent_id: 10 },
        target_id: 101,
      });

      let renderer: ReactTestRenderer.ReactTestRenderer;
      act(() => {
        renderer = ReactTestRenderer.create(
          <AddCategoryModal
            visible={true}
            onClose={onCloseMock}
            onSuccess={onSuccessMock}
            existingCategories={mockCategories}
          />
        );
      });

      const inputs = renderer!.root.findAllByType(TextInput);
      act(() => {
        inputs[0].props.onChangeText('Beverages New');
        inputs[1].props.onChangeText('Softdrinks New');
      });

      const touchables = renderer!.root.findAllByType(TouchableOpacity);
      const saveBtn = touchables.find((btn) => {
        const txt = btn.findAllByType(Text);
        return txt.some((t) => t.props.children?.toString().includes('Save Category'));
      });

      await act(async () => {
        saveBtn!.props.onPress();
      });

      expect(mockResolveCategory).toHaveBeenCalledWith('Beverages New', 'Softdrinks New');
      expect(onSuccessMock).toHaveBeenCalledWith(
        expect.objectContaining({
          target_id: 101,
          id: 101,
          name: 'Beverages > Softdrinks',
        })
      );
      expect(onCloseMock).toHaveBeenCalled();
    });

    test('Shows clear offline error message when disconnected and does not call API', async () => {
      jest.spyOn(offlineDb, 'getMetadata').mockReturnValue({ isOnline: false } as any);

      let renderer: ReactTestRenderer.ReactTestRenderer;
      act(() => {
        renderer = ReactTestRenderer.create(
          <AddCategoryModal
            visible={true}
            onClose={jest.fn()}
            onSuccess={jest.fn()}
            existingCategories={mockCategories}
          />
        );
      });

      const inputs = renderer!.root.findAllByType(TextInput);
      act(() => {
        inputs[0].props.onChangeText('New Offline Category');
      });

      const touchables = renderer!.root.findAllByType(TouchableOpacity);
      const saveBtn = touchables.find((btn) => {
        const txt = btn.findAllByType(Text);
        return txt.some((t) => t.props.children?.toString().includes('Save Category'));
      });

      await act(async () => {
        saveBtn!.props.onPress();
      });

      const texts = renderer!.root.findAllByType(Text);
      const hasOfflineMsg = texts.some((t) =>
        t.props.children?.toString().includes('Adding categories requires an active internet connection')
      );
      expect(hasOfflineMsg).toBe(true);
      expect(mockResolveCategory).not.toHaveBeenCalled();
    });
  });

  describe('CategoryFilterBar Expand/Collapse/Filter Logic', () => {
    test('Renders All plus Mains; tapping main expands subs and notifies onSelectCategory', () => {
      const onSelectCategoryMock = jest.fn();
      let renderer: ReactTestRenderer.ReactTestRenderer;

      act(() => {
        renderer = ReactTestRenderer.create(
          <CategoryFilterBar
            categories={mockCategories}
            selectedCategoryId="All"
            onSelectCategory={onSelectCategoryMock}
          />
        );
      });

      let texts = renderer!.root.findAllByType(Text);
      expect(texts.some((t) => t.props.children?.toString() === 'All')).toBe(true);
      expect(texts.some((t) => t.props.children?.toString().includes('Beverages'))).toBe(true);
      expect(texts.some((t) => t.props.children?.toString().includes('Bakery'))).toBe(true);

      // Subs initially collapsed
      expect(texts.some((t) => t.props.children?.toString().includes('Softdrinks'))).toBe(false);

      // Tap Beverages
      const touchables = renderer!.root.findAllByType(TouchableOpacity);
      const bevBtn = touchables.find((btn) => {
        const txt = btn.findAllByType(Text);
        return txt.some((t) => t.props.children?.toString().includes('Beverages'));
      });

      act(() => {
        bevBtn!.props.onPress();
      });

      expect(onSelectCategoryMock).toHaveBeenCalledWith(10);

      // Subs now visible
      texts = renderer!.root.findAllByType(Text);
      expect(texts.some((t) => t.props.children?.toString().includes('Softdrinks'))).toBe(true);
      expect(texts.some((t) => t.props.children?.toString().includes('Juices'))).toBe(true);

      // Tap Softdrinks
      const softBtn = renderer!.root.findAllByType(TouchableOpacity).find((btn) => {
        const txt = btn.findAllByType(Text);
        return txt.some((t) => t.props.children?.toString().includes('Softdrinks'));
      });

      act(() => {
        softBtn!.props.onPress();
      });

      expect(onSelectCategoryMock).toHaveBeenCalledWith(101);
    });

    test('Tapping active main collapses/clears back to All', () => {
      const onSelectCategoryMock = jest.fn();
      let renderer: ReactTestRenderer.ReactTestRenderer;

      act(() => {
        renderer = ReactTestRenderer.create(
          <CategoryFilterBar
            categories={mockCategories}
            selectedCategoryId={10}
            onSelectCategory={onSelectCategoryMock}
          />
        );
      });

      const bevBtn = renderer!.root.findAllByType(TouchableOpacity).find((btn) => {
        const txt = btn.findAllByType(Text);
        return txt.some((t) => t.props.children?.toString().includes('Beverages'));
      });

      act(() => {
        bevBtn!.props.onPress();
      });

      expect(onSelectCategoryMock).toHaveBeenCalledWith('All');
    });
  });

  describe('CategoryChipSelector for New/Edit Product', () => {
    test('Tapping main chip reveals sub chips directly below; saves under sub or main if none', () => {
      const onSelectCategoryMock = jest.fn();
      const onAddNewMock = jest.fn();
      let renderer: ReactTestRenderer.ReactTestRenderer;

      act(() => {
        renderer = ReactTestRenderer.create(
          <CategoryChipSelector
            categories={mockCategories}
            selectedCategoryId=""
            onSelectCategory={onSelectCategoryMock}
            onAddNewCategory={onAddNewMock}
          />
        );
      });

      const addBtn = renderer!.root.findAllByType(TouchableOpacity).find((btn) => {
        const txt = btn.findAllByType(Text);
        return txt.some((t) => t.props.children?.toString().includes('+ Add Category'));
      });
      act(() => {
        addBtn!.props.onPress();
      });
      expect(onAddNewMock).toHaveBeenCalled();

      // Tap Beverages main
      const bevBtn = renderer!.root.findAllByType(TouchableOpacity).find((btn) => {
        const txt = btn.findAllByType(Text);
        return txt.some((t) => t.props.children?.toString().includes('Beverages'));
      });
      act(() => {
        bevBtn!.props.onPress();
      });
      expect(onSelectCategoryMock).toHaveBeenCalledWith('10');

      // Softdrinks sub chip is now visible
      const softBtn = renderer!.root.findAllByType(TouchableOpacity).find((btn) => {
        const txt = btn.findAllByType(Text);
        return txt.some((t) => t.props.children?.toString().includes('Softdrinks'));
      });
      expect(softBtn).toBeDefined();

      act(() => {
        softBtn!.props.onPress();
      });
      expect(onSelectCategoryMock).toHaveBeenCalledWith('101');
    });
  });
});

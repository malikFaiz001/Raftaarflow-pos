// __tests__/imagePickerAndHeaderLogo.test.tsx
import React from 'react';
import { Text, Image, TouchableOpacity, NativeModules } from 'react-native';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { ThemeProvider } from '../src/theme/ThemeContext';
import * as AuthContextModule from '../src/context/AuthContext';
import RegistrationScreen from '../src/screens/RegistrationScreen';
import AppHeader from '../src/components/AppHeader';
import RaftarFlowLogo from '../src/components/RaftarFlowLogo';
import * as ImagePickerService from '../src/services/imagePickerService';

// Mock navigation
const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({
    navigate: mockNavigate,
    goBack: jest.fn(),
  }),
}));

describe('Image Picker, Header Logo & Banner Removal Verification', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('1. Informational Banner Permanent Absence', () => {
    it('confirms the banner and X button are absent from RegistrationScreen', async () => {
      let tree: any;
      await act(async () => {
        tree = ReactTestRenderer.create(
          <ThemeProvider>
            <AuthContextModule.AuthProvider>
              <RegistrationScreen />
            </AuthContextModule.AuthProvider>
          </ThemeProvider>
        );
      });

      const jsonStr = JSON.stringify(tree.toJSON());
      expect(jsonStr).not.toContain('Raftar Flow POS • Offline-first • Multi-tenant Active');
      expect(jsonStr).not.toContain('Dismiss announcement');

      const texts = tree.root.findAllByType(Text);
      const hasBannerText = texts.some((t: any) =>
        String(t.props.children).includes('Offline-first')
      );
      expect(hasBannerText).toBe(false);
    });
  });

  describe('2. Registration Image Selection Button & Preview', () => {
    it('renders "Select Image" button when no image is selected', async () => {
      let tree: any;
      await act(async () => {
        tree = ReactTestRenderer.create(
          <ThemeProvider>
            <AuthContextModule.AuthProvider>
              <RegistrationScreen />
            </AuthContextModule.AuthProvider>
          </ThemeProvider>
        );
      });

      const touchables = tree.root.findAllByType(TouchableOpacity);
      const selectBtn = touchables.find(
        (t: any) => t.props.accessibilityLabel === 'Select Image'
      );
      expect(selectBtn).toBeDefined();

      expect(selectBtn.props.accessibilityLabel).toBe('Select Image');
      const texts = selectBtn.findAllByType(Text);
      const hasText = texts.some((t: any) => [].concat(t.props.children).join('').includes('Select Image'));
      expect(hasText).toBe(true);
    });

    it('handles image selection, renders preview card, and allows removal', async () => {
      jest.spyOn(ImagePickerService, 'pickImageFromDevice').mockResolvedValue({
        didCancel: false,
        uri: 'file:///data/user/0/com.lumapos/cache/picked_logo_test.png',
        fileName: 'my_shop_logo.png',
        type: 'image/png',
        fileSize: 1024 * 250, // 250 KB
      });

      let tree: any;
      await act(async () => {
        tree = ReactTestRenderer.create(
          <ThemeProvider>
            <AuthContextModule.AuthProvider>
              <RegistrationScreen />
            </AuthContextModule.AuthProvider>
          </ThemeProvider>
        );
      });

      // Press Select Image button
      const touchables = tree.root.findAllByType(TouchableOpacity);
      const selectBtn = touchables.find(
        (t: any) => t.props.accessibilityLabel === 'Select Image'
      );

      await act(async () => {
        await selectBtn.props.onPress();
      });

      // Verify preview is displayed
      const jsonStr = JSON.stringify(tree.toJSON());
      expect(jsonStr).toContain('my_shop_logo.png');
      expect(jsonStr).toContain('250 KB');

      // Verify Remove button exists and removes the preview
      const updatedTouchables = tree.root.findAllByType(TouchableOpacity);
      const removeBtn = updatedTouchables.find(
        (t: any) => t.props.accessibilityLabel === 'Remove Selected Image'
      );
      expect(removeBtn).toBeDefined();

      await act(async () => {
        removeBtn.props.onPress();
      });

      // Verify returned to unselected state
      const revertedJson = JSON.stringify(tree.toJSON());
      expect(revertedJson).not.toContain('my_shop_logo.png');
      expect(revertedJson).toContain('Select Image');
    });

    it('handles picker cancellation gracefully without crashing or changing state', async () => {
      jest.spyOn(ImagePickerService, 'pickImageFromDevice').mockResolvedValue({
        didCancel: true,
      });

      let tree: any;
      await act(async () => {
        tree = ReactTestRenderer.create(
          <ThemeProvider>
            <AuthContextModule.AuthProvider>
              <RegistrationScreen />
            </AuthContextModule.AuthProvider>
          </ThemeProvider>
        );
      });

      const selectBtn = tree.root.findAllByType(TouchableOpacity).find(
        (t: any) => t.props.accessibilityLabel === 'Select Image'
      );

      await act(async () => {
        await selectBtn.props.onPress();
      });

      // Still in unselected state
      const jsonStr = JSON.stringify(tree.toJSON());
      expect(jsonStr).toContain('Select Image');
      expect(jsonStr).not.toContain('Failed to select');
    });

    it('formats file sizes accurately', () => {
      expect(ImagePickerService.formatFileSize(0)).toBe('0 B');
      expect(ImagePickerService.formatFileSize(512)).toBe('512 B');
      expect(ImagePickerService.formatFileSize(1024 * 100)).toBe('100 KB');
      expect(ImagePickerService.formatFileSize(1024 * 1024 * 2.5)).toBe('2.5 MB');
    });
  });

  describe('3. Header Logo & Two-Tone Brand Mark Consistency', () => {
    it('renders white badge container with subtle border in Light Mode', () => {
      let tree: any;
      act(() => {
        tree = ReactTestRenderer.create(
          <ThemeProvider initialMode="light">
            <AppHeader subtitle="REGISTER 01" />
          </ThemeProvider>
        );
      });

      const logoComponent = tree.root.findByType(RaftarFlowLogo);
      expect(logoComponent).toBeDefined();
      expect(logoComponent.props.showBackground).toBe(true);

      const jsonStr = JSON.stringify(tree.toJSON());
      expect(jsonStr).toContain('#FFFFFF'); // Always white badge
      expect(jsonStr).toContain('#E2E8F0'); // Subtle border in light mode
    });

    it('renders white badge container in Dark Mode without changing to dark navy', () => {
      let tree: any;
      act(() => {
        tree = ReactTestRenderer.create(
          <ThemeProvider initialMode="dark">
            <AppHeader subtitle="INVENTORY 01" />
          </ThemeProvider>
        );
      });

      const logoComponent = tree.root.findByType(RaftarFlowLogo);
      expect(logoComponent).toBeDefined();

      const jsonStr = JSON.stringify(tree.toJSON());
      // Container background must remain white (#FFFFFF)
      expect(jsonStr).toContain('#FFFFFF');
    });

    it('RaftarFlowLogo renders the two-tone image asset with contain resizeMode', () => {
      let tree: any;
      act(() => {
        tree = ReactTestRenderer.create(
          <RaftarFlowLogo size={38} showBackground={true} />
        );
      });

      const image = tree.root.findByType(Image);
      expect(image).toBeDefined();
      expect(image.props.resizeMode).toBe('contain');
      expect(image.props.accessibilityLabel).toBe('Raftar Flow Logo');
    });
  });
});

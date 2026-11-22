import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { Linking, Image } from 'react-native';
import BitnekaFooter from '../src/components/BitnekaFooter';
import BrandBottomWave from '../src/components/BrandBottomWave';
import LoginScreen from '../src/screens/LoginScreen';
import RegistrationScreen from '../src/screens/RegistrationScreen';
import { ThemeProvider } from '../src/theme/ThemeContext';
import * as AuthContextModule from '../src/context/AuthContext';

import { storage } from '../src/services/storage';

// Mock react-navigation hooks
const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({
    navigate: mockNavigate,
    goBack: jest.fn(),
  }),
  useRoute: () => ({
    params: {},
  }),
  useFocusEffect: jest.fn(),
}));

describe('BitnekaFooter & BrandBottomWave Component Suite', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('BitnekaFooter Component', () => {
    it('renders company name and cell phone number correctly', async () => {
      let tree: any;
      await ReactTestRenderer.act(async () => {
        tree = ReactTestRenderer.create(
          <ThemeProvider>
            <BitnekaFooter variant="onLight" />
          </ThemeProvider>
        );
      });

      const textNodes = tree.root.findAllByType('Text');
      const allText = textNodes.map((t: any) => t.props.children).flat().join(' ');

      expect(allText).toContain('Product by Bitneka Technologies');
      expect(allText).toContain('Cell: +923330200750');
    });

    it('opens telephone dialer when phone number is pressed', async () => {
      const spyOpenURL = jest.spyOn(Linking, 'openURL').mockImplementation(() => Promise.resolve() as any);

      let tree: any;
      await ReactTestRenderer.act(async () => {
        tree = ReactTestRenderer.create(
          <ThemeProvider>
            <BitnekaFooter variant="onDark" />
          </ThemeProvider>
        );
      });

      const touchable = tree.root.findByProps({ accessibilityRole: 'link' });

      await ReactTestRenderer.act(async () => {
        touchable.props.onPress();
      });

      expect(spyOpenURL).toHaveBeenCalledWith('tel:+923330200750');
      spyOpenURL.mockRestore();
    });

    it('renders onDark variant with light text colors', async () => {
      let tree: any;
      await ReactTestRenderer.act(async () => {
        tree = ReactTestRenderer.create(
          <ThemeProvider>
            <BitnekaFooter variant="onDark" />
          </ThemeProvider>
        );
      });

      const textNodes = tree.root.findAllByType('Text');
      const companyStyle = textNodes[0].props.style;
      const phoneStyle = textNodes[1].props.style;

      const flattenedCompany = Array.isArray(companyStyle) ? Object.assign({}, ...companyStyle) : companyStyle;
      const flattenedPhone = Array.isArray(phoneStyle) ? Object.assign({}, ...phoneStyle) : phoneStyle;

      expect(flattenedCompany.color).toBe('rgba(255, 255, 255, 0.85)');
      expect(flattenedPhone.color).toBe('rgba(255, 255, 255, 0.70)');
    });
  });

  describe('BrandBottomWave Component', () => {
    it('renders without crashing and mounts children', async () => {
      let tree: any;
      await ReactTestRenderer.act(async () => {
        tree = ReactTestRenderer.create(
          <ThemeProvider>
            <BrandBottomWave height={200}>
              <BitnekaFooter variant="onDark" />
            </BrandBottomWave>
          </ThemeProvider>
        );
      });

      const footer = tree.root.findByType(BitnekaFooter);
      expect(footer).toBeTruthy();
    });
  });

  describe('Seamless Logo & Footer in Login & Registration', () => {
    it('LoginScreen renders seamless logo image with zero sticker framing and BitnekaFooter in wave', async () => {
      let tree: any;
      await ReactTestRenderer.act(async () => {
        tree = ReactTestRenderer.create(
          <ThemeProvider>
            <AuthContextModule.AuthProvider>
              <LoginScreen />
            </AuthContextModule.AuthProvider>
          </ThemeProvider>
        );
      });

      const images = tree.root.findAllByType(Image);
      expect(images.length).toBeGreaterThan(0);
      const logo = images[0];
      expect(logo.props.accessibilityLabel).toBe('Raftar Flow');
      expect(logo.props.resizeMode).toBe('contain');

      const footer = tree.root.findByType(BitnekaFooter);
      expect(footer).toBeTruthy();
      expect(footer.props.variant).toBe('onDark');
    });

    it('RegistrationScreen renders seamless logo image and BitnekaFooter in wave', async () => {
      let tree: any;
      await ReactTestRenderer.act(async () => {
        tree = ReactTestRenderer.create(
          <ThemeProvider>
            <AuthContextModule.AuthProvider>
              <RegistrationScreen />
            </AuthContextModule.AuthProvider>
          </ThemeProvider>
        );
      });

      const images = tree.root.findAllByType(Image);
      expect(images.length).toBeGreaterThan(0);
      const logo = images[0];
      expect(logo.props.accessibilityLabel).toBe('Raftar Flow');

      const footer = tree.root.findByType(BitnekaFooter);
      expect(footer).toBeTruthy();
      expect(footer.props.variant).toBe('onDark');
    });
  });
});

import { lightColors, darkColors } from '../src/theme/ThemeContext';

describe('ThemeContext color tokens', () => {
  const requiredKeys = [
    'background',
    'card',
    'cardBorder',
    'surface',
    'surfaceSubtle',
    'surfaceMuted',
    'text',
    'textSecondary',
    'textMuted',
    'primary',
    'primaryDark',
    'primaryLight',
    'accent',
    'border',
    'borderLight',
    'danger',
    'dangerLight',
    'success',
    'successLight',
    'warning',
    'warningLight',
    'modalOverlay',
    'inputBg',
    'inputBorder',
  ];

  it('lightColors provides all required semantic color tokens', () => {
    for (const key of requiredKeys) {
      expect((lightColors as any)[key]).toBeDefined();
      expect(typeof (lightColors as any)[key]).toBe('string');
    }
  });

  it('darkColors provides all required semantic color tokens', () => {
    for (const key of requiredKeys) {
      expect((darkColors as any)[key]).toBeDefined();
      expect(typeof (darkColors as any)[key]).toBe('string');
    }
  });

  it('light and dark palettes have contrasting backgrounds and texts', () => {
    expect(lightColors.background).not.toBe(darkColors.background);
    expect(lightColors.text).not.toBe(darkColors.text);
    expect(lightColors.card).not.toBe(darkColors.card);
  });
});

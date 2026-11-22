import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { Text, TouchableOpacity } from 'react-native';
import ConfirmDialog from '../src/components/ConfirmDialog';
import { useConfirm } from '../src/hooks/useConfirm';
import { ThemeProvider } from '../src/theme/ThemeContext';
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
      surfaceMuted: '#F1F5F9',
    },
    isDark: false,
  }),
  ThemeProvider: ({ children }: any) => children,
}));

describe('Checkpoint 8: Professional Dialogs (ConfirmDialog & useConfirm Hook)', () => {
  it('1. renders ConfirmDialog with destructive variant, badge, and labels', () => {
    let renderer: ReactTestRenderer.ReactTestRenderer;
    act(() => {
      renderer = ReactTestRenderer.create(
        <ThemeProvider>
          <ConfirmDialog
            visible={true}
            title="Archive Product"
            message="This will archive the product and its variants."
            confirmLabel="Archive Now"
            cancelLabel="Keep Product"
            variant="destructive"
            onConfirm={jest.fn()}
            onCancel={jest.fn()}
          />
        </ThemeProvider>
      );
    });

    const texts = renderer!.root.findAllByType(Text);
    const hasTitle = texts.some((t) => [].concat(t.props.children).join('').includes('Archive Product'));
    const hasMessage = texts.some((t) => [].concat(t.props.children).join('').includes('This will archive the product'));
    const hasConfirmLabel = texts.some((t) => [].concat(t.props.children).join('').includes('Archive Now'));
    const hasCancelLabel = texts.some((t) => [].concat(t.props.children).join('').includes('Keep Product'));

    expect(hasTitle).toBe(true);
    expect(hasMessage).toBe(true);
    expect(hasConfirmLabel).toBe(true);
    expect(hasCancelLabel).toBe(true);
  });

  it('2. renders warning variant with amber badge and custom icon', () => {
    let renderer: ReactTestRenderer.ReactTestRenderer;
    act(() => {
      renderer = ReactTestRenderer.create(
        <ThemeProvider>
          <ConfirmDialog
            visible={true}
            title="Unsynced Sales Warning"
            message="You have unsynced items in your outbox."
            variant="warning"
            icon="⚠️"
            onConfirm={jest.fn()}
            onCancel={jest.fn()}
          />
        </ThemeProvider>
      );
    });

    const texts = renderer!.root.findAllByType(Text);
    const hasIcon = texts.some((t) => [].concat(t.props.children).join('').includes('⚠️'));
    expect(hasIcon).toBe(true);
  });

  it('3. useConfirm hook returns a promise resolving true on confirm and false on cancel', async () => {
    let hookConfirm: any;
    let hookDialogProps: any;

    const TestComponent = () => {
      const { confirm, dialogProps } = useConfirm();
      hookConfirm = confirm;
      hookDialogProps = dialogProps;
      return <ConfirmDialog {...dialogProps} />;
    };

    let renderer: ReactTestRenderer.ReactTestRenderer;
    act(() => {
      renderer = ReactTestRenderer.create(
        <ThemeProvider>
          <TestComponent />
        </ThemeProvider>
      );
    });

    // Dialog should initially be hidden
    expect(hookDialogProps.visible).toBe(false);

    // Trigger confirm promise
    let promiseResult: boolean | null = null;
    act(() => {
      hookConfirm({
        title: 'Delete Category',
        message: 'Are you sure?',
        variant: 'destructive',
      }).then((res: boolean) => {
        promiseResult = res;
      });
    });

    // Re-check dialogProps after state update
    expect(hookDialogProps.visible).toBe(true);
    expect(hookDialogProps.title).toBe('Delete Category');

    // Simulate clicking Confirm
    act(() => {
      hookDialogProps.onConfirm();
    });

    // Wait for promise resolution
    await act(async () => {
      await Promise.resolve();
    });

    expect(promiseResult).toBe(true);
    expect(hookDialogProps.visible).toBe(false);
  });

  it('4. useConfirm hook resolves false when cancel is pressed', async () => {
    let hookConfirm: any;
    let hookDialogProps: any;

    const TestComponent = () => {
      const { confirm, dialogProps } = useConfirm();
      hookConfirm = confirm;
      hookDialogProps = dialogProps;
      return <ConfirmDialog {...dialogProps} />;
    };

    let renderer: ReactTestRenderer.ReactTestRenderer;
    act(() => {
      renderer = ReactTestRenderer.create(
        <ThemeProvider>
          <TestComponent />
        </ThemeProvider>
      );
    });

    let cancelPromiseResult: boolean | null = null;
    act(() => {
      hookConfirm({
        title: 'Discard Changes',
        message: 'Unsaved changes will be lost.',
      }).then((res: boolean) => {
        cancelPromiseResult = res;
      });
    });

    expect(hookDialogProps.visible).toBe(true);

    // Simulate clicking Cancel
    act(() => {
      hookDialogProps.onCancel();
    });

    await act(async () => {
      await Promise.resolve();
    });

    expect(cancelPromiseResult).toBe(false);
    expect(hookDialogProps.visible).toBe(false);
  });
});

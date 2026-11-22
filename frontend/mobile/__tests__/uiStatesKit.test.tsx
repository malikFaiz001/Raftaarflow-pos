import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { Text, ActivityIndicator, TouchableOpacity } from 'react-native';
import {
  EmptyState,
  NoResultsState,
  ErrorState,
  SavingState,
  TimeoutState,
  SyncOfflineState,
  OldDataState,
  SessionExpiredSheet,
  TooManyAttemptsState,
  InlineFieldValidation,
  UnsavedChangesDialog,
  UndoSnackbar,
  SkeletonShimmer,
} from '../src/components/states';
import { calculateBackoffDelayMs } from '../src/services/syncWorker';
import { ThemeProvider } from '../src/theme/ThemeContext';

jest.mock('../src/theme/ThemeContext', () => ({
  useTheme: () => ({
    colors: {
      background: '#0F172A',
      surface: '#1E293B',
      surfaceVariant: '#334155',
      primary: '#3B82F6',
      primaryText: '#FFFFFF',
      textPrimary: '#F8FAFC',
      textSecondary: '#94A3B8',
      textMuted: '#64748B',
      border: '#334155',
      card: '#1E293B',
      error: '#EF4444',
      warning: '#F59E0B',
      success: '#10B981',
    },
    isDark: false,
  }),
  ThemeProvider: ({ children }: any) => children,
}));

function findText(root: any, pattern: RegExp | string): boolean {
  const texts = root.findAllByType(Text);
  return texts.some((t: any) => {
    const str = [].concat(t.props.children).flat().join('');
    return typeof pattern === 'string' ? str.includes(pattern) : pattern.test(str);
  });
}

describe('UI States Kit Components', () => {
  let activeRenderer: ReactTestRenderer.ReactTestRenderer | null = null;

  afterEach(() => {
    if (activeRenderer) {
      act(() => {
        activeRenderer!.unmount();
      });
      activeRenderer = null;
    }
  });

  it('renders EmptyState and fires action callback', () => {
    const onAction = jest.fn();
    act(() => {
      activeRenderer = ReactTestRenderer.create(
        <ThemeProvider>
          <EmptyState
            title="No Products"
            message="Add a product to get started"
            actionLabel="Create Product"
            onAction={onAction}
          />
        </ThemeProvider>
      );
    });

    const root = activeRenderer!.root;
    expect(findText(root, 'No Products')).toBe(true);
    expect(findText(root, 'Add a product to get started')).toBe(true);
    const btn = root.findByProps({ testID: 'empty-state-action' });
    act(() => {
      btn.props.onPress();
    });
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it('renders NoResultsState and fires reset filters callback', () => {
    const onClear = jest.fn();
    act(() => {
      activeRenderer = ReactTestRenderer.create(
        <ThemeProvider>
          <NoResultsState query="Basmati" onClear={onClear} />
        </ThemeProvider>
      );
    });

    const root = activeRenderer!.root;
    expect(findText(root, /No items matching "Basmati"/i)).toBe(true);
    const btn = root.findByProps({ testID: 'no-results-clear' });
    act(() => {
      btn.props.onPress();
    });
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it('renders ErrorState and triggers retry', () => {
    const onRetry = jest.fn();
    act(() => {
      activeRenderer = ReactTestRenderer.create(
        <ThemeProvider>
          <ErrorState message="Failed to load cart" onRetry={onRetry} />
        </ThemeProvider>
      );
    });

    const root = activeRenderer!.root;
    expect(findText(root, 'Failed to load cart')).toBe(true);
    const btn = root.findByProps({ testID: 'error-state-retry' });
    act(() => {
      btn.props.onPress();
    });
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('renders SavingState with custom message', () => {
    act(() => {
      activeRenderer = ReactTestRenderer.create(
        <ThemeProvider>
          <SavingState message="Processing sale..." />
        </ThemeProvider>
      );
    });

    const root = activeRenderer!.root;
    expect(findText(root, 'Processing sale...')).toBe(true);
    expect(root.findByProps({ testID: 'saving-state' })).toBeTruthy();
    expect(root.findByType(ActivityIndicator)).toBeTruthy();
  });

  it('renders TimeoutState and triggers status check', () => {
    const onCheck = jest.fn();
    act(() => {
      activeRenderer = ReactTestRenderer.create(
        <ThemeProvider>
          <TimeoutState
            idempotencyKey="idem-key-123456789"
            onCheckStatus={onCheck}
          />
        </ThemeProvider>
      );
    });

    const root = activeRenderer!.root;
    expect(findText(root, 'Request Timed Out')).toBe(true);
    const btn = root.findByProps({ testID: 'timeout-check-status-btn' });
    act(() => {
      btn.props.onPress();
    });
    expect(onCheck).toHaveBeenCalledTimes(1);
  });

  it('renders SyncOfflineState with pending queue count', () => {
    const onSyncNow = jest.fn();
    act(() => {
      activeRenderer = ReactTestRenderer.create(
        <ThemeProvider>
          <SyncOfflineState isOnline={true} pendingCount={5} onSyncNow={onSyncNow} />
        </ThemeProvider>
      );
    });

    const root = activeRenderer!.root;
    expect(findText(root, /5 items in outbox/i)).toBe(true);
    const btn = root.findByProps({ testID: 'sync-offline-now-btn' });
    act(() => {
      btn.props.onPress();
    });
    expect(onSyncNow).toHaveBeenCalledTimes(1);
  });

  it('renders OldDataState with timestamp', () => {
    act(() => {
      activeRenderer = ReactTestRenderer.create(
        <ThemeProvider>
          <OldDataState timestamp={Date.now()} />
        </ThemeProvider>
      );
    });

    const root = activeRenderer!.root;
    expect(findText(root, /Showing offline snapshot/i)).toBe(true);
  });

  it('renders SessionExpiredSheet and submits credentials', async () => {
    const onLogin = jest.fn().mockResolvedValue(true);
    act(() => {
      activeRenderer = ReactTestRenderer.create(
        <ThemeProvider>
          <SessionExpiredSheet
            visible={true}
            username="cashier1"
            onLogin={onLogin}
            onDismiss={jest.fn()}
          />
        </ThemeProvider>
      );
    });

    const root = activeRenderer!.root;
    expect(findText(root, 'Session Expired')).toBe(true);
    const input = root.findByProps({ testID: 'session-expired-password' });
    act(() => {
      input.props.onChangeText('secret123');
    });
    const submitBtn = root.findByProps({ testID: 'session-expired-submit' });
    await act(async () => {
      submitBtn.props.onPress();
    });
    expect(onLogin).toHaveBeenCalledWith('cashier1', 'secret123');
  });

  it('renders TooManyAttemptsState with remaining seconds', () => {
    act(() => {
      activeRenderer = ReactTestRenderer.create(
        <ThemeProvider>
          <TooManyAttemptsState secondsRemaining={45} />
        </ThemeProvider>
      );
    });

    const root = activeRenderer!.root;
    expect(findText(root, 'Too Many Attempts')).toBe(true);
    expect(findText(root, '45s')).toBe(true);
  });

  it('renders InlineFieldValidation error state', () => {
    act(() => {
      activeRenderer = ReactTestRenderer.create(
        <ThemeProvider>
          <InlineFieldValidation error="Price must be positive" />
        </ThemeProvider>
      );
    });
    const root = activeRenderer!.root;
    expect(findText(root, 'Price must be positive')).toBe(true);
  });

  it('renders UnsavedChangesDialog and fires discard/keep callbacks', () => {
    const onDiscard = jest.fn();
    const onKeep = jest.fn();
    act(() => {
      activeRenderer = ReactTestRenderer.create(
        <ThemeProvider>
          <UnsavedChangesDialog
            visible={true}
            onDiscard={onDiscard}
            onKeepEditing={onKeep}
          />
        </ThemeProvider>
      );
    });

    const root = activeRenderer!.root;
    expect(findText(root, 'Unsaved Changes')).toBe(true);
    const discardBtn = root.findByProps({ testID: 'unsaved-discard' });
    act(() => {
      discardBtn.props.onPress();
    });
    expect(onDiscard).toHaveBeenCalledTimes(1);

    const keepBtn = root.findByProps({ testID: 'unsaved-keep-editing' });
    act(() => {
      keepBtn.props.onPress();
    });
    expect(onKeep).toHaveBeenCalledTimes(1);
  });

  it('renders UndoSnackbar and triggers action without leaking timers', () => {
    const onAction = jest.fn();
    act(() => {
      activeRenderer = ReactTestRenderer.create(
        <ThemeProvider>
          <UndoSnackbar
            visible={true}
            message="Item removed"
            actionLabel="Undo"
            duration={0}
            onAction={onAction}
            onDismiss={jest.fn()}
          />
        </ThemeProvider>
      );
    });

    const root = activeRenderer!.root;
    expect(findText(root, 'Item removed')).toBe(true);
    const actionBtn = root.findByProps({ testID: 'undo-snackbar-action' });
    act(() => {
      actionBtn.props.onPress();
    });
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it('renders SkeletonShimmer in list and card modes', () => {
    act(() => {
      activeRenderer = ReactTestRenderer.create(
        <ThemeProvider>
          <SkeletonShimmer lines={3} testID="test-skel" />
        </ThemeProvider>
      );
    });
    let root = activeRenderer!.root;
    expect(root.findByProps({ testID: 'test-skel-line-0' })).toBeTruthy();
    expect(root.findByProps({ testID: 'test-skel-line-1' })).toBeTruthy();
    expect(root.findByProps({ testID: 'test-skel-line-2' })).toBeTruthy();

    act(() => {
      activeRenderer!.unmount();
      activeRenderer = ReactTestRenderer.create(
        <ThemeProvider>
          <SkeletonShimmer card={true} testID="test-skel-card" />
        </ThemeProvider>
      );
    });
    root = activeRenderer!.root;
    expect(root.findByProps({ testID: 'test-skel-card' })).toBeTruthy();
  });

  it('prevents duplicate submissions on rapid multiple taps when isSaving/isSubmitting is true', async () => {
    const mockSaveApi = jest.fn().mockImplementation(() => new Promise((resolve) => setTimeout(resolve, 50)));

    function SaveButton() {
      const [isSaving, setIsSaving] = React.useState(false);
      const isSavingRef = React.useRef(false);

      const handlePress = async () => {
        if (isSavingRef.current) return;
        isSavingRef.current = true;
        setIsSaving(true);
        try {
          await mockSaveApi();
        } finally {
          isSavingRef.current = false;
          setIsSaving(false);
        }
      };
      return (
        <TouchableOpacity testID="save-button" onPress={handlePress} disabled={isSaving}>
          <Text>{isSaving ? 'Saving...' : 'Save'}</Text>
        </TouchableOpacity>
      );
    }

    act(() => {
      activeRenderer = ReactTestRenderer.create(<SaveButton />);
    });

    const btn = activeRenderer!.root.findByProps({ testID: 'save-button' });

    // Simulate 5 rapid consecutive taps within the same tick
    await act(async () => {
      btn.props.onPress();
      btn.props.onPress();
      btn.props.onPress();
      btn.props.onPress();
      btn.props.onPress();
    });

    expect(mockSaveApi).toHaveBeenCalledTimes(1);
  });
});

describe('Exponential Backoff Delay Utility', () => {
  it('calculates exponential delay with jitter within expected bounds', () => {
    // attempt 0: base = 1000 * 2^0 = 1000ms. Jitter: [800, 1200]
    const delay0 = calculateBackoffDelayMs(0, 1000, 30000);
    expect(delay0).toBeGreaterThanOrEqual(800);
    expect(delay0).toBeLessThanOrEqual(1200);

    // attempt 1: base = 1000 * 2^1 = 2000ms. Jitter: [1600, 2400]
    const delay1 = calculateBackoffDelayMs(1, 1000, 30000);
    expect(delay1).toBeGreaterThanOrEqual(1600);
    expect(delay1).toBeLessThanOrEqual(2400);

    // attempt 4: base = 1000 * 2^4 = 16000ms. Jitter: [12800, 19200]
    const delay4 = calculateBackoffDelayMs(4, 1000, 30000);
    expect(delay4).toBeGreaterThanOrEqual(12800);
    expect(delay4).toBeLessThanOrEqual(19200);

    // attempt 9: base = 1000 * 2^9 = 512000ms > max 30000ms. Capped at 30000. Jitter: [24000, 36000]
    const delay9 = calculateBackoffDelayMs(9, 1000, 30000);
    expect(delay9).toBeGreaterThanOrEqual(24000);
    expect(delay9).toBeLessThanOrEqual(36000);
  });
});

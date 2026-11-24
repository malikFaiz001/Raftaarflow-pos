import React, { useRef, useState, useEffect, forwardRef, useImperativeHandle } from 'react';
import {
  View,
  ScrollView,
  Keyboard,
  TouchableWithoutFeedback,
  Platform,
  StyleSheet,
  findNodeHandle,
  UIManager,
  KeyboardAvoidingView,
} from 'react-native';

/**
 * KeyboardAwareForm: Reusable scrollable container ensuring form inputs are never hidden
 * by the soft keyboard on Android (including SDK 35+ edge-to-edge) and iOS.
 *
 * Features:
 * 1. Automatically listens to native keyboard show/hide events.
 * 2. Dynamically applies keyboard height + extra padding to ScrollView content.
 * 3. Supports keyboardShouldPersistTaps="handled".
 * 4. Dismisses keyboard on tapping outside inputs without losing form data.
 * 5. Provides scrollToInput helper and imperative ref methods.
 * 6. Supports optional sticky or inline footer (e.g. Save CTA).
 */
const KeyboardAwareForm = forwardRef(function KeyboardAwareForm(
  {
    children,
    style,
    contentContainerStyle,
    footer,
    stickyFooter = false,
    extraHeight = 36,
    onDismissKeyboard,
    scrollEnabled = true,
    testID = 'keyboard-aware-form',
    ...rest
  },
  ref
) {
  const scrollViewRef = useRef(null);
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const onShow = (e) => {
      const height = e.endCoordinates ? e.endCoordinates.height : 0;
      setKeyboardHeight(height);
    };

    const onHide = () => {
      setKeyboardHeight(0);
    };

    const showSub = Keyboard.addListener(showEvent, onShow);
    const hideSub = Keyboard.addListener(hideEvent, onHide);

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const handleDismiss = () => {
    Keyboard.dismiss();
    if (onDismissKeyboard) {
      onDismissKeyboard();
    }
  };

  const scrollToInput = (inputRef) => {
    if (!inputRef || !scrollViewRef.current) return;
    const node = findNodeHandle(inputRef.current || inputRef);
    if (!node) return;

    if (scrollViewRef.current.scrollResponderScrollNativeHandleToKeyboard) {
      scrollViewRef.current.scrollResponderScrollNativeHandleToKeyboard(
        node,
        extraHeight + 24,
        true
      );
    } else {
      try {
        UIManager.measureLayout(
          node,
          findNodeHandle(scrollViewRef.current),
          () => {},
          (x, y, width, height) => {
            scrollViewRef.current?.scrollTo({
              y: Math.max(0, y - extraHeight),
              animated: true,
            });
          }
        );
      } catch (err) {
        // Fallback if measurement fails
      }
    }
  };

  useImperativeHandle(ref, () => ({
    scrollToInput,
    scrollTo: (options) => scrollViewRef.current?.scrollTo(options),
    scrollToEnd: (options) => scrollViewRef.current?.scrollToEnd(options),
    dismissKeyboard: handleDismiss,
    getKeyboardHeight: () => keyboardHeight,
  }));

  const basePaddingBottom = (contentContainerStyle?.paddingBottom != null)
    ? Number(contentContainerStyle.paddingBottom)
    : 16;
  const dynamicPaddingBottom = keyboardHeight > 0
    ? basePaddingBottom + keyboardHeight + extraHeight
    : basePaddingBottom;

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={{ flex: 1 }}
    >
      <TouchableWithoutFeedback
        onPress={handleDismiss}
        accessible={false}
        testID={`${testID}-dismiss-touchable`}
      >
        <View style={[styles.container, style]} testID={testID}>
          <ScrollView
            ref={scrollViewRef}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="none"
            showsVerticalScrollIndicator={false}
            scrollEnabled={scrollEnabled}
            contentContainerStyle={[
              styles.contentContainer,
              contentContainerStyle,
              { paddingBottom: dynamicPaddingBottom },
            ]}
            testID={`${testID}-scroll`}
            {...rest}
          >
            {typeof children === 'function'
              ? children({ scrollToInput, keyboardHeight })
              : children}
            {!stickyFooter && footer && (
              <View style={styles.footerContainer} testID={`${testID}-inline-footer`}>
                {footer}
              </View>
            )}
          </ScrollView>
          {stickyFooter && footer && (
            <View
              style={[styles.stickyFooter, { bottom: keyboardHeight }]}
              testID={`${testID}-sticky-footer`}
            >
              {footer}
            </View>
          )}
        </View>
      </TouchableWithoutFeedback>
    </KeyboardAvoidingView>
  );
});

export default KeyboardAwareForm;

const styles = StyleSheet.create({
  container: {
    flex: 1,
    width: '100%',
  },
  contentContainer: {
    flexGrow: 1,
  },
  footerContainer: {
    marginTop: 16,
  },
  stickyFooter: {
    width: '100%',
  },
});

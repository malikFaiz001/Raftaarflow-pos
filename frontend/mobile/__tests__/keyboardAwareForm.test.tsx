import React, { useRef } from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { View, Text, TextInput, Keyboard, TouchableWithoutFeedback } from 'react-native';
import KeyboardAwareForm from '../src/components/KeyboardAwareForm';

describe('KeyboardAwareForm Component Tests', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders children with keyboardShouldPersistTaps="handled"', () => {
    let renderer: any;
    act(() => {
      renderer = ReactTestRenderer.create(
        <KeyboardAwareForm testID="test-form">
          <Text testID="child-text">Form Field Content</Text>
        </KeyboardAwareForm>
      );
    });

    const scroll = renderer.root.findByProps({ testID: 'test-form-scroll' });
    expect(scroll).toBeDefined();
    expect(scroll.props.keyboardShouldPersistTaps).toBe('handled');

    const text = renderer.root.findByProps({ testID: 'child-text' });
    expect(text.props.children).toBe('Form Field Content');
  });

  it('dismisses keyboard when tapping outside inputs', () => {
    const dismissSpy = jest.spyOn(Keyboard, 'dismiss');
    const onDismissKeyboard = jest.fn();

    let renderer: any;
    act(() => {
      renderer = ReactTestRenderer.create(
        <KeyboardAwareForm
          testID="test-form"
          onDismissKeyboard={onDismissKeyboard}
        >
          <TextInput testID="input-1" value="hello" />
        </KeyboardAwareForm>
      );
    });

    const touchable = renderer.root.findByProps({ testID: 'test-form-dismiss-touchable' });
    expect(touchable).toBeDefined();

    act(() => {
      touchable.props.onPress();
    });

    expect(dismissSpy).toHaveBeenCalled();
    expect(onDismissKeyboard).toHaveBeenCalled();
  });

  it('subscribes to keyboard events and adjusts padding dynamically', () => {
    let keyboardCallback: any = null;
    let hideCallback: any = null;

    jest.spyOn(Keyboard, 'addListener').mockImplementation((event: string, cb: any) => {
      if (event === 'keyboardDidShow' || event === 'keyboardWillShow') {
        keyboardCallback = cb;
      }
      if (event === 'keyboardDidHide' || event === 'keyboardWillHide') {
        hideCallback = cb;
      }
      return { remove: jest.fn() } as any;
    });

    let renderer: any;
    act(() => {
      renderer = ReactTestRenderer.create(
        <KeyboardAwareForm
          testID="test-form"
          extraHeight={40}
          contentContainerStyle={{ paddingBottom: 20 }}
        >
          <TextInput testID="field" value="test" />
        </KeyboardAwareForm>
      );
    });

    let scroll = renderer.root.findByProps({ testID: 'test-form-scroll' });
    let flatStyle = Array.isArray(scroll.props.contentContainerStyle)
      ? Object.assign({}, ...scroll.props.contentContainerStyle.filter(Boolean))
      : scroll.props.contentContainerStyle;
    expect(flatStyle.paddingBottom).toBe(20);

    // Simulate keyboard show with 280px height
    if (keyboardCallback) {
      act(() => {
        keyboardCallback({ endCoordinates: { height: 280 } });
      });
    }

    scroll = renderer.root.findByProps({ testID: 'test-form-scroll' });
    flatStyle = Array.isArray(scroll.props.contentContainerStyle)
      ? Object.assign({}, ...scroll.props.contentContainerStyle.filter(Boolean))
      : scroll.props.contentContainerStyle;
    // base (20) + keyboardHeight (280) + extraHeight (40) = 340
    expect(flatStyle.paddingBottom).toBe(340);

    // Simulate keyboard hide
    if (hideCallback) {
      act(() => {
        hideCallback();
      });
    }

    scroll = renderer.root.findByProps({ testID: 'test-form-scroll' });
    flatStyle = Array.isArray(scroll.props.contentContainerStyle)
      ? Object.assign({}, ...scroll.props.contentContainerStyle.filter(Boolean))
      : scroll.props.contentContainerStyle;
    expect(flatStyle.paddingBottom).toBe(20);
  });

  it('supports inline and sticky footers', () => {
    let rendererInline: any;
    act(() => {
      rendererInline = ReactTestRenderer.create(
        <KeyboardAwareForm
          testID="inline-form"
          footer={<Text testID="footer-text">Save Button</Text>}
        >
          <Text>Content</Text>
        </KeyboardAwareForm>
      );
    });

    expect(rendererInline.root.findByProps({ testID: 'inline-form-inline-footer' })).toBeDefined();

    let rendererSticky: any;
    act(() => {
      rendererSticky = ReactTestRenderer.create(
        <KeyboardAwareForm
          testID="sticky-form"
          stickyFooter
          footer={<Text testID="sticky-footer-text">Save Button Sticky</Text>}
        >
          <Text>Content</Text>
        </KeyboardAwareForm>
      );
    });

    expect(rendererSticky.root.findByProps({ testID: 'sticky-form-sticky-footer' })).toBeDefined();
  });

  it('supports input focus order chain with returnKeyType next and done', () => {
    const onSubmitDone = jest.fn();
    const secondInputFocus = jest.fn();

    const TestFormComponent = () => {
      const secondRef = useRef<any>(null);
      return (
        <KeyboardAwareForm testID="chain-form">
          <TextInput
            testID="input-first"
            returnKeyType="next"
            onSubmitEditing={() => secondRef.current?.focus()}
          />
          <TextInput
            ref={secondRef}
            testID="input-second"
            returnKeyType="done"
            onSubmitEditing={onSubmitDone}
          />
        </KeyboardAwareForm>
      );
    };

    let renderer: any;
    act(() => {
      renderer = ReactTestRenderer.create(<TestFormComponent />);
    });

    const first = renderer.root.findByProps({ testID: 'input-first' });
    const second = renderer.root.findByProps({ testID: 'input-second' });

    expect(first.props.returnKeyType).toBe('next');
    expect(second.props.returnKeyType).toBe('done');

    // Trigger done submission
    act(() => {
      second.props.onSubmitEditing();
    });
    expect(onSubmitDone).toHaveBeenCalled();
  });
});

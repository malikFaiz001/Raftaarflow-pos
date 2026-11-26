import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { ActivityIndicator, Text, TouchableOpacity } from 'react-native';
import AnimatedDoorButton from '../src/components/AnimatedDoorButton';

describe('AnimatedDoorButton Component', () => {
  it('renders login mode with label and vector door icon', () => {
    let tree: any;
    act(() => {
      tree = ReactTestRenderer.create(
        <AnimatedDoorButton mode="login" label="Sign In" />
      );
    });

    const root = tree.root;
    const textNodes = root.findAllByType(Text);
    const labelNode = textNodes.find((t: any) => t.props.children === 'Sign In');
    expect(labelNode).toBeDefined();

    // Not loading: no ActivityIndicator
    expect(root.findAllByType(ActivityIndicator).length).toBe(0);
  });

  it('renders logout mode with label and calls onPress on press', () => {
    const mockPress = jest.fn();
    let tree: any;
    act(() => {
      tree = ReactTestRenderer.create(
        <AnimatedDoorButton mode="logout" label="Log Out" onPress={mockPress} />
      );
    });

    const button = tree.root.findByType(TouchableOpacity);
    act(() => {
      button.props.onPress();
    });

    expect(mockPress).toHaveBeenCalledTimes(1);
  });

  it('shows ActivityIndicator when loading=true and disables press', () => {
    const mockPress = jest.fn();
    let tree: any;
    act(() => {
      tree = ReactTestRenderer.create(
        <AnimatedDoorButton
          mode="login"
          label="Sign In →"
          loading={true}
          onPress={mockPress}
        />
      );
    });

    const root = tree.root;
    expect(root.findAllByType(ActivityIndicator).length).toBe(1);

    const button = root.findByType(TouchableOpacity);
    expect(button.props.disabled).toBe(true);
  });

  it('executes onComplete after logout animation finishes', () => {
    const mockComplete = jest.fn();
    let tree: any;
    act(() => {
      tree = ReactTestRenderer.create(
        <AnimatedDoorButton
          mode="logout"
          label="Log Out"
          onComplete={mockComplete}
        />
      );
    });

    const button = tree.root.findByType(TouchableOpacity);
    act(() => {
      button.props.onPress();
    });

    expect(mockComplete).toHaveBeenCalledTimes(1);
  });
});

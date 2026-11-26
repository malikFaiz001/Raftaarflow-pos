import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { Linking, Image, TouchableOpacity, Text } from 'react-native';
import PostLoginPromoModal from '../src/components/PostLoginPromoModal';

describe('PostLoginPromoModal Component', () => {
  let openUrlSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    openUrlSpy = jest.spyOn(Linking, 'openURL').mockImplementation(() => Promise.resolve() as any);
  });

  afterEach(() => {
    openUrlSpy.mockRestore();
    jest.useRealTimers();
  });

  it('renders modal with promo ad image and initial 10s countdown badge', () => {
    let tree: any;
    act(() => {
      tree = ReactTestRenderer.create(
        <PostLoginPromoModal visible={true} onClose={jest.fn()} />
      );
    });

    const root = tree.root;
    // Check that promo image is rendered with aspectRatio 0.68
    const image = root.findByType(Image);
    expect(image.props.style).toEqual(
      expect.objectContaining({ aspectRatio: 0.68, width: '100%' })
    );

    // Initial countdown should display 10s
    const textNodes = root.findAllByType(Text);
    const countdown = textNodes.find(
      (t: any) => String(t.props.children) === '10s'
    );
    expect(countdown).toBeDefined();

    // Close button should NOT exist yet
    const closeBtn = root
      .findAllByType(TouchableOpacity)
      .filter((t: any) => t.props.testID === 'close-promo-ad-btn');
    expect(closeBtn.length).toBe(0);
  });

  it('blocks hardware back button while countdown is active', () => {
    const onClose = jest.fn();
    let tree: any;
    act(() => {
      tree = ReactTestRenderer.create(
        <PostLoginPromoModal visible={true} onClose={onClose} />
      );
    });

    const modal = tree.root.findByType('Modal');
    // Simulate Android hardware back button
    act(() => {
      modal.props.onRequestClose();
    });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('counts down to 0s, displays close button, and calls onClose on tap', () => {
    const onClose = jest.fn();
    let tree: any;
    act(() => {
      tree = ReactTestRenderer.create(
        <PostLoginPromoModal visible={true} onClose={onClose} />
      );
    });

    // Advance 5 seconds -> should show 5s
    act(() => {
      jest.advanceTimersByTime(5000);
    });
    let textNodes = tree.root.findAllByType(Text);
    expect(textNodes.some((t: any) => String(t.props.children) === '5s')).toBe(true);
    expect(
      tree.root
        .findAllByType(TouchableOpacity)
        .filter((t: any) => t.props.testID === 'close-promo-ad-btn').length
    ).toBe(0);

    // Advance remaining 5 seconds (total 10s)
    act(() => {
      jest.advanceTimersByTime(5000);
    });

    // Close button should now be visible
    const closeBtns = tree.root
      .findAllByType(TouchableOpacity)
      .filter((t: any) => t.props.testID === 'close-promo-ad-btn');
    expect(closeBtns.length).toBe(1);

    // Tap close button
    act(() => {
      closeBtns[0].props.onPress();
    });
    expect(onClose).toHaveBeenCalledTimes(1);

    // Hardware back button now works after 10s
    const modal = tree.root.findByType('Modal');
    act(() => {
      modal.props.onRequestClose();
    });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('opens WhatsApp with pre-filled message when tapping the ad graphic', () => {
    let tree: any;
    act(() => {
      tree = ReactTestRenderer.create(
        <PostLoginPromoModal visible={true} onClose={jest.fn()} />
      );
    });

    const root = tree.root;
    // Find the touchable wrapper around the image
    const touchables = root.findAllByType(TouchableOpacity);
    const adTouchable = touchables.find(
      (t: any) =>
        t.props.accessibilityLabel ===
        'Contact us on WhatsApp for thermal printer and paper rolls'
    );
    expect(adTouchable).toBeDefined();

    act(() => {
      adTouchable.props.onPress();
    });

    expect(openUrlSpy).toHaveBeenCalledWith(
      'https://wa.me/923330200750?text=Hi%2C%20I%20am%20interested%20in%20the%20Raftar%20Flow%20thermal%20printer%20and%20paper%20rolls.'
    );
  });
});

import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Image, Platform, Pressable, View, useWindowDimensions } from 'react-native';
import { Icon, type IconName } from './icon';
import { Text, colors } from './ui';

const NATIVE_DRIVER = Platform.OS !== 'web';

export type PortalDestination = {
  key: string;
  label: string;
  icon: IconName;
  active: boolean;
  badge?: number;
  imageUrl?: string | null;
  onPress: () => void;
};

function NavTab({ item, wide }: { item: PortalDestination; wide: boolean }) {
  const activeAnim = useRef(new Animated.Value(item.active ? 1 : 0)).current;
  const iconScale = useRef(new Animated.Value(1)).current;
  const prevActive = useRef(item.active);
  const handledTouchRef = useRef(false);

  useEffect(() => {
    if (item.active && !prevActive.current) {
      iconScale.setValue(0.9);
      Animated.spring(iconScale, {
        toValue: 1,
        speed: 38,
        bounciness: 5,
        useNativeDriver: NATIVE_DRIVER,
      }).start();
    }
    prevActive.current = item.active;

    Animated.timing(activeAnim, {
      toValue: item.active ? 1 : 0,
      duration: 130,
      easing: Easing.out(Easing.quad),
      useNativeDriver: NATIVE_DRIVER,
    }).start();
  }, [activeAnim, iconScale, item.active]);

  const handlePressIn = () => {
    handledTouchRef.current = true;
    item.onPress();
  };

  const handlePress = () => {
    if (handledTouchRef.current) {
      handledTouchRef.current = false;
      return;
    }
    item.onPress();
  };

  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={item.badge ? `${item.label}, ${item.badge} pending` : item.label}
      aria-selected={item.active}
      accessibilityState={{ selected: item.active }}
      onPressIn={handlePressIn}
      onPress={handlePress}
      style={({ pressed }) => ({
        flex: wide ? undefined : 1,
        minWidth: 0,
        minHeight: wide ? 48 : 58,
        paddingHorizontal: wide ? 16 : 2,
        paddingTop: 6,
        paddingBottom: wide ? 6 : 4,
        flexDirection: wide ? 'row' : 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: wide ? 8 : 2,
        borderRadius: 8,
        backgroundColor: wide && item.active ? colors.pale : 'transparent',
        opacity: pressed ? 0.84 : 1,
        transform: [{ scale: pressed ? 0.96 : 1 }],
        position: 'relative',
      })}
    >
      <Animated.View
        style={{
          width: 24,
          height: 24,
          position: 'relative',
          alignItems: 'center',
          justifyContent: 'center',
          transform: [{ scale: iconScale }],
        }}
      >
        {item.imageUrl ? (
          <Image
            source={{ uri: item.imageUrl }}
            accessibilityLabel="Profile photo"
            style={{
              width: 24,
              height: 24,
              borderRadius: 12,
              borderWidth: item.active ? 2 : 1,
              borderColor: item.active ? colors.teal : colors.line,
            }}
          />
        ) : (
          <Icon name={item.icon} size={22} color={item.active ? colors.teal : '#46544F'} />
        )}
        {!!item.badge && item.badge > 0 && (
          <View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={{
              position: 'absolute',
              top: -5,
              right: -13,
              minWidth: 18,
              height: 18,
              paddingHorizontal: 4,
              borderRadius: 10,
              backgroundColor: colors.danger,
              alignItems: 'center',
              justifyContent: 'center',
              borderWidth: 1.5,
              borderColor: colors.white,
            }}
          >
            <Text style={{ color: colors.white, fontSize: 10, lineHeight: 12, fontWeight: '700' }}>
              {item.badge > 99 ? '99+' : item.badge}
            </Text>
          </View>
        )}
      </Animated.View>

      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.8}
        style={{
          color: item.active ? colors.teal : '#46544F',
          fontSize: wide ? 14 : 12,
          lineHeight: 16,
          fontWeight: item.active ? '600' : '500',
          maxWidth: wide ? 144 : '100%',
          textAlign: 'center',
        }}
      >
        {item.label}
      </Text>

      {!wide && (
        <Animated.View
          pointerEvents="none"
          style={{
            marginTop: 2,
            width: 22,
            height: 3,
            borderRadius: 999,
            backgroundColor: colors.teal,
            opacity: activeAnim,
            transform: [
              {
                scaleX: activeAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0.35, 1],
                }),
              },
            ],
          }}
        />
      )}
    </Pressable>
  );
}

// Customer, rider, guest, and staff portals share the same navigation sizing.
export function PortalNavigation({ items }: { items: PortalDestination[] }) {
  const wide = useWindowDimensions().width >= 760;
  return (
    <View
      accessibilityRole="tablist"
      style={{ flexDirection: 'row', gap: wide ? 8 : 0, justifyContent: 'space-around' }}
    >
      {items.map(item => (
        <NavTab key={item.key} item={item} wide={wide} />
      ))}
    </View>
  );
}

import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Image, Platform, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import { colors, Text } from './ui';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const MIN_DISPLAY_MS = 2850;

export const BRAND_GRADIENT = ['#0B554F', '#0F766E', '#115E59'] as const;

export function SplashOverlay({ ready, onFirstLayout }: { ready: boolean; onFirstLayout?: () => void }) {
  const [minElapsed, setMinElapsed] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  const logoScale = useRef(new Animated.Value(0.82)).current;
  const logoOpacity = useRef(new Animated.Value(0)).current;

  const textOpacity = useRef(new Animated.Value(0)).current;
  const textTranslateY = useRef(new Animated.Value(14)).current;

  const haloPulse = useRef(new Animated.Value(0)).current;
  const progressScale = useRef(new Animated.Value(0.06)).current;

  const exitOpacity = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const timer = setTimeout(() => setMinElapsed(true), MIN_DISPLAY_MS);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    let haloLoop: Animated.CompositeAnimation | null = null;

    // Clean, non-conflicting choreography:
    // 1. Logo badge fades & springs gently into place
    // 2. Wordmark + tagline glide up smoothly
    // 3. Only after entrance settles, a single calm halo breathes slowly
    Animated.sequence([
      Animated.parallel([
        Animated.timing(logoOpacity, {
          toValue: 1,
          duration: 420,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.spring(logoScale, {
          toValue: 1,
          friction: 8,
          tension: 55,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ]),
      Animated.parallel([
        Animated.timing(textOpacity, {
          toValue: 1,
          duration: 420,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(textTranslateY, {
          toValue: 0,
          duration: 420,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ]),
    ]).start(({ finished }) => {
      if (!finished) return;
      haloLoop = Animated.loop(
        Animated.sequence([
          Animated.timing(haloPulse, {
            toValue: 1,
            duration: 1600,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
          Animated.timing(haloPulse, {
            toValue: 0,
            duration: 1600,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
        ]),
      );
      haloLoop.start();
    });

    // Smooth single-pass determinate progress bar over the splash duration
    Animated.timing(progressScale, {
      toValue: 1,
      duration: MIN_DISPLAY_MS - 250,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start();

    return () => {
      haloLoop?.stop();
    };
  }, [haloPulse, logoOpacity, logoScale, progressScale, textOpacity, textTranslateY]);

  useEffect(() => {
    if (!ready || !minElapsed || dismissed) return;
    Animated.timing(exitOpacity, {
      toValue: 0,
      duration: 420,
      easing: Easing.inOut(Easing.quad),
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start(({ finished }) => {
      if (finished) setDismissed(true);
    });
  }, [dismissed, exitOpacity, minElapsed, ready]);

  if (dismissed) return null;

  return (
    <Animated.View
      accessibilityLabel="Launching MediFind"
      onLayout={onFirstLayout}
      pointerEvents={ready && minElapsed ? 'none' : 'auto'}
      style={[StyleSheet.absoluteFill, styles.root, { opacity: exitOpacity }]}
    >
      <StatusBar style="light" />
      <LinearGradient
        colors={[...BRAND_GRADIENT]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.gradient}
      >
        {/* Static soft ambient backdrop circles (no competing oscillation) */}
        <View pointerEvents="none" style={styles.orbTop} />
        <View pointerEvents="none" style={styles.orbBottom} />

        {/* Center Brand Stage */}
        <View style={styles.center}>
          <View style={styles.badgeStage}>
            <Animated.View
              pointerEvents="none"
              style={[
                styles.softHalo,
                {
                  opacity: haloPulse.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0.18, 0.38],
                  }),
                  transform: [
                    {
                      scale: haloPulse.interpolate({
                        inputRange: [0, 1],
                        outputRange: [1, 1.16],
                      }),
                    },
                  ],
                },
              ]}
            />

            <Animated.View
              style={[
                styles.logoBadge,
                {
                  opacity: logoOpacity,
                  transform: [{ scale: logoScale }],
                },
              ]}
            >
              <Image
                source={require('../../assets/brand/mark.png')}
                style={styles.logoImage}
                resizeMode="contain"
              />
            </Animated.View>
          </View>

          <Animated.View
            style={[
              styles.wordmarkWrap,
              {
                opacity: textOpacity,
                transform: [{ translateY: textTranslateY }],
              },
            ]}
          >
            <View style={styles.wordmarkRow}>
              <Text style={styles.wordmark}>MediFind</Text>
              <View style={styles.mintDot} />
            </View>
            <Text style={styles.tagline}>Nearby pharmacy stock & medicine ordering</Text>
          </Animated.View>
        </View>

        {/* Smooth Left-to-Right Progress Fill */}
        <Animated.View style={[styles.footer, { opacity: textOpacity }]}>
          <View style={styles.progressTrack}>
            <Animated.View
              style={[
                styles.progressFill,
                {
                  transform: [
                    {
                      translateX: progressScale.interpolate({
                        inputRange: [0, 1],
                        outputRange: [-168, 0],
                      }),
                    },
                  ],
                },
              ]}
            />
          </View>
          <Text style={styles.footerLabel}>Preparing nearby pharmacies…</Text>
        </Animated.View>
      </LinearGradient>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: {
    zIndex: 999,
  },
  gradient: {
    flex: 1,
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 56,
    paddingHorizontal: 24,
    overflow: 'hidden',
  },
  orbTop: {
    position: 'absolute',
    width: 320,
    height: 320,
    borderRadius: 160,
    top: -120,
    right: -95,
    backgroundColor: '#A7F3D0',
    opacity: 0.09,
  },
  orbBottom: {
    position: 'absolute',
    width: 280,
    height: 280,
    borderRadius: 140,
    bottom: -100,
    left: -90,
    backgroundColor: '#FFFFFF',
    opacity: 0.06,
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 24,
  },
  badgeStage: {
    width: 128,
    height: 128,
    alignItems: 'center',
    justifyContent: 'center',
  },
  softHalo: {
    position: 'absolute',
    width: 116,
    height: 116,
    borderRadius: 36,
    backgroundColor: '#A7F3D0',
  },
  logoBadge: {
    width: 96,
    height: 96,
    borderRadius: 28,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#022C28',
    shadowOpacity: 0.32,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 10 },
    elevation: 10,
  },
  logoImage: {
    width: 54,
    height: 54,
  },
  wordmarkWrap: {
    alignItems: 'center',
    gap: 6,
  },
  wordmarkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  wordmark: {
    fontSize: 34,
    lineHeight: 42,
    fontWeight: '700',
    letterSpacing: -1,
    color: colors.white,
  },
  mintDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#6EE7B7',
    marginTop: 10,
  },
  tagline: {
    fontSize: 14,
    lineHeight: 21,
    color: '#D4F0E9',
    textAlign: 'center',
    fontWeight: '500',
  },
  footer: {
    alignItems: 'center',
    gap: 12,
    width: '100%',
  },
  progressTrack: {
    width: 168,
    height: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    overflow: 'hidden',
  },
  progressFill: {
    width: 168,
    height: 5,
    borderRadius: 999,
    backgroundColor: '#A7F3D0',
  },
  footerLabel: {
    fontSize: 12,
    lineHeight: 17,
    color: 'rgba(212, 240, 233, 0.85)',
    fontWeight: '500',
    letterSpacing: 0.2,
  },
});

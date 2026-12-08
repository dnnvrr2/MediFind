import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Image,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import { router } from 'expo-router';
import { colors, Text } from '../components/ui';
import { Icon, type IconName } from '../components/icon';
import { BRAND_GRADIENT } from '../components/splash-overlay';
import { markWelcomeSeen } from '../state/welcome';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';

type Slide = {
  key: string;
  eyebrow: string;
  title: string;
  accentTitle: string;
  detail: string;
  highlights: { icon: IconName; label: string }[];
};

const SLIDES: readonly Slide[] = [
  {
    key: 'search',
    eyebrow: 'REAL-TIME AVAILABILITY',
    title: 'Find the right medicine,',
    accentTitle: 'in stock nearby.',
    detail:
      'Search by brand or generic name and compare live stock, strength, and unit prices across participating Cagayan de Oro pharmacies.',
    highlights: [
      { icon: 'search', label: 'Brand & generic' },
      { icon: 'pharmacy', label: 'Verified branches' },
      { icon: 'location', label: 'Near your barangay' },
    ],
  },
  {
    key: 'prescription',
    eyebrow: 'PHARMACIST GUIDANCE',
    title: 'Upload prescriptions',
    accentTitle: 'privately & safely.',
    detail:
      'Send a photo or PDF straight to an open pharmacy. A licensed pharmacist reviews your request and unlocks exact approved quantities.',
    highlights: [
      { icon: 'camera', label: 'Photo or PDF' },
      { icon: 'check', label: 'Pharmacist verified' },
      { icon: 'prescription', label: 'Encrypted storage' },
    ],
  },
  {
    key: 'delivery',
    eyebrow: 'FLEXIBLE FULFILLMENT',
    title: 'Skip the line with',
    accentTitle: 'pickup or delivery.',
    detail:
      'Reserve your order ahead for quick counter pickup or have a vetted MediFind rider bring your medicines straight to your doorstep.',
    highlights: [
      { icon: 'pickup', label: 'Express pickup' },
      { icon: 'delivery', label: 'Doorstep delivery' },
      { icon: 'bell', label: 'Live order updates' },
    ],
  },
];

function SlideVisualStage({
  index,
  cardOneOpacity,
  cardOneY,
  cardTwoOpacity,
  cardTwoY,
}: {
  index: number;
  cardOneOpacity: Animated.Value;
  cardOneY: Animated.Value;
  cardTwoOpacity: Animated.Value;
  cardTwoY: Animated.Value;
}) {
  const firstStyle = {
    opacity: cardOneOpacity,
    transform: [{ translateY: cardOneY }],
  };
  const secondStyle = {
    opacity: cardTwoOpacity,
    transform: [{ translateY: cardTwoY }],
  };

  if (index === 0) {
    return (
      <View style={styles.mockContainer}>
        <Animated.View style={[styles.mockSearchBar, firstStyle]}>
          <View style={styles.mockSearchIconWrap}>
            <Icon name="search" size={16} color={colors.teal} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.mockSearchQuery}>Amoxicillin 500mg</Text>
            <Text style={styles.mockSearchSub}>Capsule · 3 pharmacies nearby</Text>
          </View>
          <View style={styles.mockAmberPill}>
            <Text style={styles.mockAmberText}>Live</Text>
          </View>
        </Animated.View>

        <Animated.View style={[styles.mockCardPrimary, secondStyle]}>
          <View style={styles.mockIconSquare}>
            <Icon name="medicine" size={20} color={colors.teal} />
          </View>
          <View style={{ flex: 1, gap: 3 }}>
            <View style={styles.mockBetween}>
              <Text style={styles.mockCardTitle}>Divisoria Care Pharmacy</Text>
              <Text style={styles.mockPrice}>₱12.50</Text>
            </View>
            <View style={styles.mockBetween}>
              <Text style={styles.mockCardMeta}>0.8 km · Open now</Text>
              <View style={styles.mockStockBadge}>
                <View style={styles.mockGreenDot} />
                <Text style={styles.mockStockText}>48 in stock</Text>
              </View>
            </View>
          </View>
        </Animated.View>
      </View>
    );
  }

  if (index === 1) {
    return (
      <View style={styles.mockContainer}>
        <Animated.View style={[styles.mockCardPrimary, firstStyle]}>
          <View style={styles.mockIconSquare}>
            <Icon name="prescription" size={21} color={colors.teal} />
          </View>
          <View style={{ flex: 1, gap: 3 }}>
            <View style={styles.mockBetween}>
              <Text style={styles.mockCardTitle}>Prescription #RX-204</Text>
              <View style={styles.mockStockBadge}>
                <Icon name="check" size={12} color={colors.teal} />
                <Text style={styles.mockStockText}>Approved</Text>
              </View>
            </View>
            <Text style={styles.mockCardMeta}>Reviewed by Licensed Pharmacist</Text>
          </View>
        </Animated.View>

        <Animated.View style={[styles.mockRxGrantCard, secondStyle]}>
          <View style={styles.mockBetween}>
            <Text style={styles.mockGrantLabel}>APPROVED FOR ORDERING</Text>
            <Text style={styles.mockGrantQty}>21 caps</Text>
          </View>
          <Text style={styles.mockCardTitle}>Co-Amoxiclav 625mg Tablet</Text>
          <View style={styles.mockPrivateBanner}>
            <Icon name="check" size={14} color={colors.teal} />
            <Text style={styles.mockPrivateText}>Protected with end-to-end file encryption</Text>
          </View>
        </Animated.View>
      </View>
    );
  }

  return (
    <View style={styles.mockContainer}>
      <Animated.View style={[styles.mockTrackCard, firstStyle]}>
        <View style={styles.mockBetween}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
            <View style={styles.mockIconSquare}>
              <Icon name="delivery" size={20} color={colors.teal} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.mockCardTitle}>Order #MF-8492</Text>
              <Text style={styles.mockCardMeta}>Arriving in ~15 mins</Text>
            </View>
          </View>
          <View style={styles.mockAmberPill}>
            <Text style={styles.mockAmberText}>On the way</Text>
          </View>
        </View>

        <View style={styles.mockStepsRow}>
          {['Accepted', 'Packed', 'Out for delivery'].map(stepLabel => (
            <View key={stepLabel} style={styles.mockStepItem}>
              <View style={[styles.mockStepDot, styles.mockStepDotActive]}>
                <Icon name="check" size={11} color={colors.white} />
              </View>
              <Text style={styles.mockStepLabel}>{stepLabel}</Text>
            </View>
          ))}
        </View>
      </Animated.View>

      <Animated.View style={[styles.mockCardSecondary, secondStyle]}>
        <Icon name="pickup" size={16} color={colors.teal} />
        <Text style={styles.mockSecondaryText} numberOfLines={1}>
          Counter pickup available · Zero delivery fee
        </Text>
      </Animated.View>
    </View>
  );
}

function PaginationDot({
  active,
  onPress,
  index,
}: {
  active: boolean;
  onPress: () => void;
  index: number;
}) {
  const anim = useRef(new Animated.Value(active ? 1 : 0)).current;

  useEffect(() => {
    Animated.timing(anim, {
      toValue: active ? 1 : 0,
      duration: 240,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [active, anim]);

  const width = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [8, 28],
  });

  const backgroundColor = anim.interpolate({
    inputRange: [0, 1],
    outputRange: ['rgba(255, 255, 255, 0.28)', '#A7F3D0'],
  });

  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={`Slide ${index + 1} of ${SLIDES.length}`}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      hitSlop={10}
      style={{ paddingVertical: 8 }}
    >
      <Animated.View style={[styles.dot, { width, backgroundColor }]} />
    </Pressable>
  );
}

export default function Welcome() {
  const { width: viewportWidth } = useWindowDimensions();
  const wide = viewportWidth >= 820;
  const compact = viewportWidth < 390;

  const [step, setStep] = useState(0);
  const stepRef = useRef(0);
  stepRef.current = step;
  const exitingRef = useRef(false);

  const contentOpacity = useRef(new Animated.Value(0)).current;
  const contentX = useRef(new Animated.Value(0)).current;

  const cardOneOpacity = useRef(new Animated.Value(0)).current;
  const cardOneY = useRef(new Animated.Value(8)).current;
  const cardTwoOpacity = useRef(new Animated.Value(0)).current;
  const cardTwoY = useRef(new Animated.Value(10)).current;

  const runSlideEntrance = useCallback(
    (fromX = 0) => {
      contentX.setValue(fromX);
      contentOpacity.setValue(fromX === 0 ? 0 : 0.45);
      cardOneOpacity.setValue(0.4);
      cardOneY.setValue(8);
      cardTwoOpacity.setValue(0.3);
      cardTwoY.setValue(10);

      Animated.parallel([
        Animated.timing(contentOpacity, {
          toValue: 1,
          duration: 165,
          easing: Easing.out(Easing.quad),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(contentX, {
          toValue: 0,
          duration: 165,
          easing: Easing.out(Easing.quad),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(cardOneOpacity, {
          toValue: 1,
          duration: 170,
          easing: Easing.out(Easing.quad),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(cardOneY, {
          toValue: 0,
          duration: 170,
          easing: Easing.out(Easing.quad),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.sequence([
          Animated.delay(45),
          Animated.parallel([
            Animated.timing(cardTwoOpacity, {
              toValue: 1,
              duration: 170,
              easing: Easing.out(Easing.quad),
              useNativeDriver: USE_NATIVE_DRIVER,
            }),
            Animated.timing(cardTwoY, {
              toValue: 0,
              duration: 170,
              easing: Easing.out(Easing.quad),
              useNativeDriver: USE_NATIVE_DRIVER,
            }),
          ]),
        ]),
      ]).start();
    },
    [cardOneOpacity, cardOneY, cardTwoOpacity, cardTwoY, contentOpacity, contentX],
  );

  useEffect(() => {
    runSlideEntrance(0);
  }, [runSlideEntrance]);

  const goToStep = useCallback(
    (nextStep: number) => {
      const clamped = Math.max(0, Math.min(SLIDES.length - 1, nextStep));
      if (clamped === stepRef.current) return;
      const direction = clamped > stepRef.current ? 1 : -1;
      setStep(clamped);
      runSlideEntrance(direction * 16);
    },
    [runSlideEntrance],
  );

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, gesture) =>
          Math.abs(gesture.dx) > 16 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.25,
        onPanResponderRelease: (_, gesture) => {
          if (gesture.dx < -34 && stepRef.current < SLIDES.length - 1) {
            goToStep(stepRef.current + 1);
          } else if (gesture.dx > 34 && stepRef.current > 0) {
            goToStep(stepRef.current - 1);
          }
        },
      }),
    [goToStep],
  );

  const exitImmediately = useCallback((navigate: () => void) => {
    if (exitingRef.current) return;
    exitingRef.current = true;
    void markWelcomeSeen();
    navigate();
  }, []);

  function finishToHome() {
    exitImmediately(() => router.replace('/'));
  }

  function finishToSignIn() {
    exitImmediately(() => router.replace('/account/sign-in'));
  }

  function openManual() {
    exitImmediately(() => router.push('/help'));
  }

  const current = SLIDES[step];
  const isLast = step === SLIDES.length - 1;

  return (
    <LinearGradient
      colors={[...BRAND_GRADIENT]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={styles.gradientRoot}
    >
      <StatusBar style="light" />
      {/* Matching ambient backdrop circles from SplashOverlay */}
      <View pointerEvents="none" style={styles.orbTop} />
      <View pointerEvents="none" style={styles.orbBottom} />

      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          bounces={false}
        >
          <View style={[styles.shell, wide && styles.shellWide]}>
            {/* Top Brand + Skip Bar */}
            <View style={styles.topBar}>
              <View style={styles.brandRow}>
                <View style={styles.brandMarkBadge}>
                  <Image
                    source={require('../../assets/brand/mark.png')}
                    accessibilityLabel="MediFind"
                    style={{ width: 22, height: 22 }}
                  />
                </View>
                <Text style={styles.brandTitle}>MediFind</Text>
                <View style={styles.mintDot} />
              </View>

              {!isLast ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Skip intro"
                  onPress={finishToHome}
                  style={({ pressed }) => [styles.glassPillBtn, pressed && { opacity: 0.72 }]}
                >
                  <Text style={styles.glassPillText}>Skip</Text>
                </Pressable>
              ) : (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Back to previous slide"
                  onPress={() => goToStep(step - 1)}
                  style={({ pressed }) => [styles.glassPillBtn, pressed && { opacity: 0.72 }]}
                >
                  <Text style={styles.glassPillText}>Back</Text>
                </Pressable>
              )}
            </View>

            {/* Main Responsive Body */}
            <View {...panResponder.panHandlers} style={[styles.mainBody, wide && styles.mainBodyWide]}>
              {/* Frosted Glass Visual Showcase */}
              <Animated.View
                style={[
                  styles.heroWrap,
                  wide && styles.heroWrapWide,
                  {
                    opacity: contentOpacity,
                    transform: [{ translateX: contentX }],
                  },
                ]}
              >
                <View style={[styles.glassStage, compact && { padding: 16 }]}>
                  <View style={styles.stagePillRow}>
                    <View style={styles.eyebrowPill}>
                      <Text style={styles.eyebrowText}>{current.eyebrow}</Text>
                    </View>
                    <Text style={styles.stepCounter}>
                      {step + 1} / {SLIDES.length}
                    </Text>
                  </View>

                  <SlideVisualStage
                    index={step}
                    cardOneOpacity={cardOneOpacity}
                    cardOneY={cardOneY}
                    cardTwoOpacity={cardTwoOpacity}
                    cardTwoY={cardTwoY}
                  />
                </View>
              </Animated.View>

              {/* Copy + Controls Column */}
              <View style={[styles.copyColumn, wide && styles.copyColumnWide]}>
                <Animated.View
                  style={{
                    gap: 14,
                    opacity: contentOpacity,
                    transform: [{ translateX: contentX }],
                  }}
                >
                  <View style={{ gap: 2 }}>
                    <Text
                      accessibilityRole="header"
                      style={[styles.headline, compact && { fontSize: 26, lineHeight: 33 }]}
                    >
                      {current.title}
                    </Text>
                    <Text
                      style={[styles.headlineAccent, compact && { fontSize: 26, lineHeight: 33 }]}
                    >
                      {current.accentTitle}
                    </Text>
                  </View>

                  <Text style={styles.description}>{current.detail}</Text>

                  {/* Frosted Feature Chips */}
                  <View style={styles.chipsRow}>
                    {current.highlights.map(item => (
                      <View key={item.label} style={styles.highlightChip}>
                        <Icon name={item.icon} size={14} color="#A7F3D0" />
                        <Text style={styles.highlightText}>{item.label}</Text>
                      </View>
                    ))}
                  </View>
                </Animated.View>

                {/* Pagination + Branded Dark-Surface Buttons */}
                <View style={styles.actionsWrap}>
                  <View style={styles.dotsRow} accessibilityRole="tablist">
                    {SLIDES.map((sItem, i) => (
                      <PaginationDot
                        key={sItem.key}
                        index={i}
                        active={i === step}
                        onPress={() => goToStep(i)}
                      />
                    ))}
                  </View>

                  {!isLast ? (
                    <View style={{ gap: 10 }}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => goToStep(step + 1)}
                        style={({ pressed }) => [styles.primaryWhiteBtn, pressed && { opacity: 0.88 }]}
                      >
                        <Text style={styles.primaryWhiteBtnText}>Continue</Text>
                      </Pressable>

                      <View style={styles.subLinksRow}>
                        {step > 0 ? (
                          <Pressable
                            accessibilityRole="button"
                            onPress={() => goToStep(step - 1)}
                            style={styles.textAction}
                          >
                            <Text style={styles.textActionLabel}>Previous</Text>
                          </Pressable>
                        ) : (
                          <Pressable
                            accessibilityRole="link"
                            onPress={finishToSignIn}
                            style={styles.textAction}
                          >
                            <Text style={styles.textActionLabel}>
                              Already have an account? Sign in
                            </Text>
                          </Pressable>
                        )}
                      </View>
                    </View>
                  ) : (
                    <View style={{ gap: 10 }}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={finishToHome}
                        style={({ pressed }) => [styles.primaryWhiteBtn, pressed && { opacity: 0.88 }]}
                      >
                        <Icon name="search" size={18} color="#0B554F" />
                        <Text style={styles.primaryWhiteBtnText}>Get started</Text>
                      </Pressable>

                      <Pressable
                        accessibilityRole="button"
                        onPress={finishToSignIn}
                        style={({ pressed }) => [
                          styles.secondaryGlassBtn,
                          pressed && { opacity: 0.78 },
                        ]}
                      >
                        <Icon name="profile" size={18} color={colors.white} />
                        <Text style={styles.secondaryGlassBtnText}>
                          Sign in or create account
                        </Text>
                      </Pressable>

                      <View style={styles.subLinksRow}>
                        <Pressable
                          accessibilityRole="link"
                          onPress={openManual}
                          style={styles.textAction}
                        >
                          <Text style={styles.textActionLabel}>Read the user manual</Text>
                        </Pressable>
                      </View>
                    </View>
                  )}
                </View>
              </View>
            </View>
          </View>
        </ScrollView>
      </SafeAreaView>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  gradientRoot: {
    flex: 1,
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
  safeArea: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 12,
  },
  shell: {
    width: '100%',
    maxWidth: 500,
    alignSelf: 'center',
    flexGrow: 1,
    justifyContent: 'space-between',
    gap: 14,
  },
  shellWide: {
    maxWidth: 960,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderRadius: 28,
    padding: 32,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    flexGrow: 0,
    gap: 28,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 44,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  brandMarkBadge: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#022C28',
    shadowOpacity: 0.24,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 5,
  },
  brandTitle: {
    fontSize: 21,
    lineHeight: 27,
    fontWeight: '700',
    letterSpacing: -0.5,
    color: colors.white,
  },
  mintDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#6EE7B7',
    marginTop: 6,
    marginLeft: -4,
  },
  glassPillBtn: {
    minHeight: 38,
    paddingHorizontal: 15,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  glassPillText: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
    color: colors.white,
  },
  mainBody: {
    flexGrow: 1,
    justifyContent: 'space-between',
    gap: 16,
  },
  mainBodyWide: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 36,
    flexGrow: 0,
  },
  heroWrap: {
    width: '100%',
  },
  heroWrapWide: {
    flex: 1.06,
  },
  glassStage: {
    borderRadius: 22,
    padding: 16,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.18)',
    gap: 13,
  },
  stagePillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  eyebrowPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(167, 243, 208, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(167, 243, 208, 0.28)',
  },
  eyebrowText: {
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '700',
    letterSpacing: 0.6,
    color: '#D4F0E9',
  },
  stepCounter: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
    color: 'rgba(255, 255, 255, 0.78)',
    fontVariant: ['tabular-nums'],
  },
  mockContainer: {
    gap: 11,
  },
  mockSearchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.white,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 11,
    shadowColor: '#012B27',
    shadowOpacity: 0.22,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 5,
  },
  mockSearchIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: colors.pale,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mockSearchQuery: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '700',
    color: colors.dark,
  },
  mockSearchSub: {
    fontSize: 11,
    lineHeight: 15,
    color: colors.muted,
  },
  mockAmberPill: {
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  mockAmberText: {
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '700',
    color: '#92400E',
  },
  mockCardPrimary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.white,
    borderRadius: 15,
    padding: 14,
    shadowColor: '#012B27',
    shadowOpacity: 0.22,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  mockIconSquare: {
    width: 40,
    height: 40,
    borderRadius: 11,
    backgroundColor: colors.pale,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mockBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  mockCardTitle: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '700',
    color: colors.dark,
    flexShrink: 1,
  },
  mockPrice: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '700',
    color: colors.teal,
    fontVariant: ['tabular-nums'],
  },
  mockCardMeta: {
    fontSize: 12,
    lineHeight: 16,
    color: colors.muted,
  },
  mockStockBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.pale,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  mockGreenDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#10B981',
  },
  mockStockText: {
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '600',
    color: colors.teal,
  },
  mockCardSecondary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
    borderRadius: 13,
    paddingHorizontal: 13,
    paddingVertical: 11,
  },
  mockSecondaryText: {
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '600',
    color: colors.dark,
    flex: 1,
  },
  mockRxGrantCard: {
    backgroundColor: colors.white,
    borderRadius: 15,
    padding: 14,
    gap: 6,
    shadowColor: '#012B27',
    shadowOpacity: 0.2,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 5,
  },
  mockGrantLabel: {
    fontSize: 10,
    lineHeight: 14,
    fontWeight: '700',
    letterSpacing: 0.5,
    color: colors.teal,
  },
  mockGrantQty: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    color: colors.dark,
  },
  mockPrivateBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.pale,
    borderRadius: 9,
    paddingHorizontal: 9,
    paddingVertical: 6,
    marginTop: 2,
  },
  mockPrivateText: {
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '600',
    color: colors.teal,
    flex: 1,
  },
  mockTrackCard: {
    backgroundColor: colors.white,
    borderRadius: 16,
    padding: 14,
    gap: 14,
    shadowColor: '#012B27',
    shadowOpacity: 0.22,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  mockStepsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 6,
    borderTopWidth: 1,
    borderColor: colors.line,
  },
  mockStepItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  mockStepDot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#CBD8D3',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mockStepDotActive: {
    backgroundColor: colors.teal,
  },
  mockStepLabel: {
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '600',
    color: colors.dark,
  },
  copyColumn: {
    flexGrow: 1,
    gap: 14,
    justifyContent: 'space-between',
  },
  copyColumnWide: {
    flex: 1,
    flexGrow: 0,
    gap: 26,
  },
  headline: {
    fontSize: 27,
    lineHeight: 34,
    fontWeight: '700',
    letterSpacing: -0.7,
    color: colors.white,
  },
  headlineAccent: {
    fontSize: 27,
    lineHeight: 34,
    fontWeight: '700',
    letterSpacing: -0.7,
    color: '#A7F3D0',
  },
  description: {
    fontSize: 14,
    lineHeight: 21,
    color: '#D7F0E9',
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  highlightChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
  },
  highlightText: {
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '600',
    color: '#ECFDF5',
  },
  actionsWrap: {
    gap: 10,
    paddingTop: 2,
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  dot: {
    height: 8,
    borderRadius: 999,
  },
  primaryWhiteBtn: {
    minHeight: 48,
    borderRadius: 12,
    paddingHorizontal: 20,
    paddingVertical: 12,
    backgroundColor: colors.white,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    shadowColor: '#022C28',
    shadowOpacity: 0.25,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 5,
  },
  primaryWhiteBtnText: {
    color: '#0B554F',
    fontWeight: '700',
    fontSize: 15,
    lineHeight: 22,
  },
  secondaryGlassBtn: {
    minHeight: 46,
    borderRadius: 12,
    paddingHorizontal: 20,
    paddingVertical: 11,
    backgroundColor: 'rgba(255, 255, 255, 0.13)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.28)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  secondaryGlassBtnText: {
    color: colors.white,
    fontWeight: '600',
    fontSize: 15,
    lineHeight: 22,
  },
  subLinksRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
  },
  textAction: {
    minHeight: 32,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textActionLabel: {
    fontSize: 13,
    lineHeight: 19,
    fontWeight: '600',
    color: '#D4F0E9',
  },
});

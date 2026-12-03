import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Image, Platform, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Colors, FontFamily } from '@/constants/theme';

const SPLASH_ICON = require('../../../assets/images/splash-icon.png');
const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TRACK_WIDTH = 172;
const BAR_WIDTH = 64;

type AppLaunchScreenProps = {
  isDark: boolean;
  exiting?: boolean;
  onExitComplete?: () => void;
  statusText?: string;
};

/**
 * Layar pembuka (loading screen) beranimasi saat aplikasi Praktikeun. pertama kali dibuka.
 */
export function AppLaunchScreen({
  isDark,
  exiting = false,
  onExitComplete,
  statusText = 'Menyiapkan ruang praktikum...',
}: AppLaunchScreenProps) {
  const insets = useSafeAreaInsets();
  const colors = isDark ? Colors.dark : Colors.light;
  const bgColor = isDark ? colors.background : colors.baltic;

  const [containerOpacity] = useState(() => new Animated.Value(1));
  const [brandOpacity] = useState(() => new Animated.Value(0));
  const [brandScale] = useState(() => new Animated.Value(0.9));
  const [brandTranslateY] = useState(() => new Animated.Value(12));
  const [progressSweep] = useState(() => new Animated.Value(0));

  const hasStartedExitRef = useRef(false);
  const isMountedRef = useRef(true);
  const onExitCompleteRef = useRef(onExitComplete);

  useEffect(() => {
    onExitCompleteRef.current = onExitComplete;
  }, [onExitComplete]);

  useEffect(() => {
    isMountedRef.current = true;

    const entrance = Animated.parallel([
      Animated.timing(brandOpacity, {
        toValue: 1,
        duration: 420,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(brandScale, {
        toValue: 1,
        duration: 420,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(brandTranslateY, {
        toValue: 0,
        duration: 420,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    ]);

    const sweepLoop = Animated.loop(
      Animated.timing(progressSweep, {
        toValue: 1,
        duration: 1100,
        easing: Easing.inOut(Easing.ease),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    );

    entrance.start();
    sweepLoop.start();

    return () => {
      isMountedRef.current = false;
      entrance.stop();
      sweepLoop.stop();
    };
  }, [brandOpacity, brandScale, brandTranslateY, progressSweep]);

  useEffect(() => {
    if (!exiting || hasStartedExitRef.current) return;
    hasStartedExitRef.current = true;

    const exitAnim = Animated.timing(containerOpacity, {
      toValue: 0,
      duration: 260,
      easing: Easing.out(Easing.quad),
      useNativeDriver: USE_NATIVE_DRIVER,
    });

    exitAnim.start(() => {
      if (isMountedRef.current) {
        onExitCompleteRef.current?.();
      }
    });
  }, [containerOpacity, exiting]);

  const barTranslateX = progressSweep.interpolate({
    inputRange: [0, 1],
    outputRange: [-BAR_WIDTH, TRACK_WIDTH],
  });

  return (
    <Animated.View
      accessibilityRole="progressbar"
      accessibilityLabel="Memuat aplikasi Praktikeun"
      pointerEvents={exiting ? 'none' : 'auto'}
      style={[
        styles.container,
        {
          backgroundColor: bgColor,
          opacity: containerOpacity,
          paddingTop: insets.top,
          paddingBottom: Math.max(insets.bottom, 24),
        },
      ]}
    >
      <StatusBar style="light" />

      <View style={styles.orbTopRight} pointerEvents="none" />
      <View style={styles.orbBottomLeft} pointerEvents="none" />

      <View style={styles.spacer} />

      <Animated.View
        style={[
          styles.brandBlock,
          {
            opacity: brandOpacity,
            transform: [{ scale: brandScale }, { translateY: brandTranslateY }],
          },
        ]}
      >
        <View style={styles.emblemRing}>
          <Image source={SPLASH_ICON} style={styles.emblemImage} resizeMode="contain" />
        </View>

        <View style={styles.wordmarkRow}>
          <Text style={styles.wordmark}>Praktikeun</Text>
          <Text style={[styles.wordmarkDot, { color: colors.rosy }]}>.</Text>
        </View>

        <Text style={styles.tagline}>Manajemen Praktikum &amp; Presensi Lab</Text>
      </Animated.View>

      <View style={styles.spacer} />

      <View style={styles.footer}>
        <View style={styles.progressTrack}>
          <Animated.View
            style={[
              styles.progressBar,
              {
                backgroundColor: colors.pacific,
                transform: [{ translateX: barTranslateX }],
              },
            ]}
          />
        </View>

        <Text style={styles.statusText} numberOfLines={1}>
          {statusText}
        </Text>
        <Text style={styles.versionChip}>v1.0.0</Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 999,
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 24,
    overflow: 'hidden',
  },
  orbTopRight: {
    position: 'absolute',
    top: -110,
    right: -85,
    width: 300,
    height: 300,
    borderRadius: 150,
    backgroundColor: 'rgba(31, 167, 193, 0.18)',
  },
  orbBottomLeft: {
    position: 'absolute',
    bottom: -120,
    left: -90,
    width: 280,
    height: 280,
    borderRadius: 140,
    backgroundColor: 'rgba(213, 80, 54, 0.12)',
  },
  spacer: {
    flex: 1,
  },
  brandBlock: {
    alignItems: 'center',
    gap: 10,
  },
  emblemRing: {
    width: 124,
    height: 124,
    borderRadius: 34,
    backgroundColor: 'rgba(252, 252, 250, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(188, 232, 242, 0.22)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emblemImage: {
    width: 108,
    height: 108,
  },
  wordmarkRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  wordmark: {
    fontFamily: FontFamily.displayBold,
    fontSize: 34,
    lineHeight: 40,
    letterSpacing: -0.4,
    color: '#FCFCFA',
  },
  wordmarkDot: {
    fontFamily: FontFamily.displayBold,
    fontSize: 36,
    lineHeight: 40,
  },
  tagline: {
    fontFamily: FontFamily.sansRegular,
    fontSize: 13.5,
    lineHeight: 19,
    color: 'rgba(252, 252, 250, 0.78)',
    textAlign: 'center',
  },
  footer: {
    alignItems: 'center',
    gap: 10,
    width: '100%',
  },
  progressTrack: {
    width: TRACK_WIDTH,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(252, 252, 250, 0.18)',
    overflow: 'hidden',
  },
  progressBar: {
    width: BAR_WIDTH,
    height: 4,
    borderRadius: 2,
  },
  statusText: {
    fontFamily: FontFamily.sansMedium,
    fontSize: 12,
    lineHeight: 16,
    color: 'rgba(252, 252, 250, 0.76)',
    textAlign: 'center',
  },
  versionChip: {
    fontFamily: FontFamily.monoMedium,
    fontSize: 10.5,
    letterSpacing: 0.6,
    color: 'rgba(188, 232, 242, 0.7)',
  },
});

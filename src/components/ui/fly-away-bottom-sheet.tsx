import React, { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Animated,
  Easing,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type DimensionValue,
  type GestureResponderHandlers,
} from 'react-native';
import { X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Colors, FontFamily, MaxContentWidth, Radius } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';

export type FlyAwayBottomSheetProps = {
  visible: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
  maxHeight?: DimensionValue;
  dismissDisabled?: boolean;
  allowBodyDrag?: boolean;
};

export function FlyAwayBottomSheet({
  visible,
  onClose,
  title,
  subtitle,
  children,
  footer,
  maxHeight = '86%',
  dismissDisabled = false,
  allowBodyDrag = false,
}: FlyAwayBottomSheetProps) {
  const colors = useColorScheme() === 'dark' ? Colors.dark : Colors.light;
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const fullHeight = Math.max(320, windowHeight - Math.max(insets.top, 8));

  const resolvedMaxHeight = useMemo(() => {
    if (typeof maxHeight === 'number') {
      return Math.min(maxHeight, fullHeight);
    }
    if (typeof maxHeight === 'string' && maxHeight.endsWith('%')) {
      const pct = parseFloat(maxHeight);
      if (Number.isFinite(pct) && pct > 0) {
        return Math.min(Math.round((pct / 100) * windowHeight), fullHeight);
      }
    }
    return Math.min(Math.round(windowHeight * 0.86), fullHeight);
  }, [fullHeight, maxHeight, windowHeight]);

  const [prevVisible, setPrevVisible] = useState(visible);
  const [mounted, setMounted] = useState(visible);
  const [useCustomHeight, setUseCustomHeight] = useState(false);
  const [{ headerPanHandlers, bodyPanHandlers }, setPanHandlersState] = useState<{
    headerPanHandlers: GestureResponderHandlers;
    bodyPanHandlers: GestureResponderHandlers;
  }>({ headerPanHandlers: {}, bodyPanHandlers: {} });

  const [translateY] = useState(() => new Animated.Value(visible ? 0 : 440));
  const [backdropOpacity] = useState(() => new Animated.Value(visible ? 1 : 0));
  const [animatedHeight] = useState(() => new Animated.Value(0));
  const useNativeDriver = Platform.OS !== 'web';

  const isExpandedRef = useRef(false);
  const useCustomHeightRef = useRef(false);
  const currentSheetHeightRef = useRef(0);
  const naturalHeightRef = useRef(0);
  const dragStartHeightRef = useRef(0);
  const dragModeRef = useRef<'none' | 'resize' | 'dismiss'>('none');
  const wasVisibleRef = useRef(false);
  const onCloseRef = useRef(onClose);
  const fullHeightRef = useRef(fullHeight);
  const resolvedMaxHeightRef = useRef(resolvedMaxHeight);
  const dismissDisabledRef = useRef(dismissDisabled);

  useEffect(() => {
    onCloseRef.current = onClose;
    fullHeightRef.current = fullHeight;
    resolvedMaxHeightRef.current = resolvedMaxHeight;
    dismissDisabledRef.current = dismissDisabled;
    if (isExpandedRef.current) {
      animatedHeight.setValue(fullHeight);
    }
  }, [animatedHeight, dismissDisabled, fullHeight, onClose, resolvedMaxHeight]);

  if (visible !== prevVisible) {
    setPrevVisible(visible);
    if (visible) {
      setMounted(true);
      setUseCustomHeight(false);
    }
  }

  useEffect(() => {
    const shouldClaimVerticalDrag = (dy: number, dx: number) => {
      if (Math.abs(dy) <= 5 || Math.abs(dy) <= Math.abs(dx) * 1.1) {
        return false;
      }
      if (dismissDisabledRef.current && !isExpandedRef.current && dy > 0) {
        return false;
      }
      return true;
    };

    const handleGrant = () => {
      dragModeRef.current = 'none';
      const baseHeight = currentSheetHeightRef.current || resolvedMaxHeightRef.current;
      dragStartHeightRef.current = baseHeight;
      animatedHeight.setValue(baseHeight);
    };

    const handleMove = (dy: number) => {
      const targetFullHeight = fullHeightRef.current;
      const targetMaxHeight = resolvedMaxHeightRef.current;

      if (!isExpandedRef.current) {
        if (dy < 0) {
          dragModeRef.current = 'resize';
          const startH = dragStartHeightRef.current;
          const nextH = Math.min(targetFullHeight, Math.max(startH, startH - dy));
          animatedHeight.setValue(nextH);
          if (!useCustomHeightRef.current) {
            useCustomHeightRef.current = true;
            setUseCustomHeight(true);
          }
          translateY.setValue(0);
        } else if (dy > 0) {
          if (dismissDisabledRef.current) {
            return;
          }
          if (dragModeRef.current === 'resize') {
            animatedHeight.setValue(dragStartHeightRef.current);
          }
          dragModeRef.current = 'dismiss';
          translateY.setValue(dy);
        }
        return;
      }

      const collapsedH = Math.min(
        naturalHeightRef.current || targetMaxHeight,
        targetMaxHeight,
      );
      if (dy > 0) {
        dragModeRef.current = 'resize';
        const rawH = targetFullHeight - dy;
        const nextH = Math.max(collapsedH, rawH);
        animatedHeight.setValue(nextH);
        if (rawH < collapsedH && !dismissDisabledRef.current) {
          translateY.setValue((collapsedH - rawH) * 0.65);
        } else {
          translateY.setValue(0);
        }
      } else {
        animatedHeight.setValue(targetFullHeight);
        translateY.setValue(0);
      }
    };

    const handleRelease = (dy: number, vy: number) => {
      const targetFullHeight = fullHeightRef.current;
      const targetMaxHeight = resolvedMaxHeightRef.current;
      const mode = dragModeRef.current;
      dragModeRef.current = 'none';

      if (!isExpandedRef.current) {
        if (mode === 'resize') {
          if (-dy > 40 || vy < -0.4) {
            isExpandedRef.current = true;
            useCustomHeightRef.current = true;
            setUseCustomHeight(true);
            Animated.spring(animatedHeight, {
              toValue: targetFullHeight,
              damping: 24,
              stiffness: 240,
              useNativeDriver: false,
            }).start();
            return;
          }
          const startH = dragStartHeightRef.current;
          Animated.spring(animatedHeight, {
            toValue: startH,
            damping: 24,
            stiffness: 240,
            useNativeDriver: false,
          }).start(({ finished }) => {
            if (finished && !isExpandedRef.current) {
              useCustomHeightRef.current = false;
              setUseCustomHeight(false);
            }
          });
          return;
        }

        if (mode === 'dismiss') {
          if (!dismissDisabledRef.current && (dy > 48 || vy > 0.45)) {
            onCloseRef.current();
            return;
          }
          Animated.spring(translateY, {
            toValue: 0,
            damping: 22,
            stiffness: 240,
            useNativeDriver,
          }).start();
        }
        return;
      }

      const collapsedH = Math.min(
        naturalHeightRef.current || targetMaxHeight,
        targetMaxHeight,
      );
      if (dy > 48 || vy > 0.45) {
        isExpandedRef.current = false;
        Animated.parallel([
          Animated.spring(animatedHeight, {
            toValue: collapsedH,
            damping: 24,
            stiffness: 240,
            useNativeDriver: false,
          }),
          Animated.spring(translateY, {
            toValue: 0,
            damping: 22,
            stiffness: 240,
            useNativeDriver,
          }),
        ]).start(({ finished }) => {
          if (finished && !isExpandedRef.current) {
            useCustomHeightRef.current = false;
            setUseCustomHeight(false);
          }
        });
        return;
      }

      Animated.parallel([
        Animated.spring(animatedHeight, {
          toValue: targetFullHeight,
          damping: 24,
          stiffness: 240,
          useNativeDriver: false,
        }),
        Animated.spring(translateY, {
          toValue: 0,
          damping: 22,
          stiffness: 240,
          useNativeDriver,
        }),
      ]).start();
    };

    const handleTerminate = () => {
      dragModeRef.current = 'none';
      if (isExpandedRef.current) {
        Animated.parallel([
          Animated.spring(animatedHeight, {
            toValue: fullHeightRef.current,
            damping: 24,
            stiffness: 240,
            useNativeDriver: false,
          }),
          Animated.spring(translateY, {
            toValue: 0,
            damping: 22,
            stiffness: 240,
            useNativeDriver,
          }),
        ]).start();
      } else {
        Animated.spring(translateY, {
          toValue: 0,
          damping: 22,
          stiffness: 240,
          useNativeDriver,
        }).start(() => {
          useCustomHeightRef.current = false;
          setUseCustomHeight(false);
        });
      }
    };

    const headerResponder = PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, gesture) =>
        shouldClaimVerticalDrag(gesture.dy, gesture.dx),
      onMoveShouldSetPanResponderCapture: (_, gesture) =>
        shouldClaimVerticalDrag(gesture.dy, gesture.dx),
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: handleGrant,
      onPanResponderMove: (_, gesture) => handleMove(gesture.dy),
      onPanResponderRelease: (_, gesture) => handleRelease(gesture.dy, gesture.vy),
      onPanResponderTerminate: handleTerminate,
    });

    const bodyResponder = PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_, gesture) =>
        shouldClaimVerticalDrag(gesture.dy, gesture.dx),
      onMoveShouldSetPanResponderCapture: (_, gesture) =>
        shouldClaimVerticalDrag(gesture.dy, gesture.dx),
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: handleGrant,
      onPanResponderMove: (_, gesture) => handleMove(gesture.dy),
      onPanResponderRelease: (_, gesture) => handleRelease(gesture.dy, gesture.vy),
      onPanResponderTerminate: handleTerminate,
    });

    setPanHandlersState({
      headerPanHandlers: headerResponder.panHandlers,
      bodyPanHandlers: bodyResponder.panHandlers,
    });
  }, [animatedHeight, translateY, useNativeDriver]);

  useEffect(() => {
    if (visible && !wasVisibleRef.current) {
      wasVisibleRef.current = true;
      isExpandedRef.current = false;
      useCustomHeightRef.current = false;
      dragModeRef.current = 'none';
      naturalHeightRef.current = 0;
      currentSheetHeightRef.current = 0;
      translateY.setValue(Math.min(420, windowHeight * 0.5));
      backdropOpacity.setValue(0);
      Animated.parallel([
        Animated.spring(translateY, {
          toValue: 0,
          damping: 24,
          stiffness: 240,
          mass: 0.9,
          useNativeDriver,
        }),
        Animated.timing(backdropOpacity, {
          toValue: 1,
          duration: 240,
          easing: Easing.out(Easing.cubic),
          useNativeDriver,
        }),
      ]).start();
    } else if (!visible && wasVisibleRef.current) {
      wasVisibleRef.current = false;
      Animated.parallel([
        Animated.timing(translateY, {
          toValue: Math.max(460, windowHeight),
          duration: 200,
          easing: Easing.in(Easing.cubic),
          useNativeDriver,
        }),
        Animated.timing(backdropOpacity, {
          toValue: 0,
          duration: 200,
          easing: Easing.in(Easing.cubic),
          useNativeDriver,
        }),
      ]).start(({ finished }) => {
        if (finished) {
          setMounted(false);
        }
      });
    }
  }, [backdropOpacity, translateY, useNativeDriver, visible, windowHeight]);

  if (!mounted) return null;

  const requestClose = () => {
    if (!dismissDisabled) {
      onClose();
    }
  };

  return (
    <Modal
      visible={mounted}
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={requestClose}
    >
      <KeyboardAvoidingView
        behavior="padding"
        style={styles.overlay}
      >
        <Animated.View
          style={[
            styles.backdrop,
            { backgroundColor: colors.scrim, opacity: backdropOpacity },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Tutup ${title}`}
            onPress={requestClose}
            style={styles.backdropPress}
          />
        </Animated.View>

        <Animated.View
          style={[
            styles.sheetWrapper,
            {
              transform: [{ translateY }],
            },
          ]}
        >
          <Animated.View
            onLayout={(event) => {
              const measuredHeight = event.nativeEvent.layout.height;
              currentSheetHeightRef.current = measuredHeight;
              if (!isExpandedRef.current && dragModeRef.current === 'none') {
                naturalHeightRef.current = measuredHeight;
              }
            }}
            style={[
              styles.sheet,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                maxHeight: useCustomHeight ? fullHeight : resolvedMaxHeight,
                paddingBottom: Math.max(insets.bottom, 14),
              },
              useCustomHeight ? { height: animatedHeight } : null,
            ]}
          >
            <View
              {...headerPanHandlers}
              style={[
                styles.dragZone,
                Platform.OS === 'web'
                  ? ({ userSelect: 'none', touchAction: 'none', cursor: 'grab' } as object)
                  : null,
              ]}
            >
              <View style={[styles.handle, { backgroundColor: colors.borderStrong }]} />
              <View style={styles.header}>
                <View style={styles.headerText}>
                  <Text
                    selectable={false}
                    style={[styles.title, { color: colors.textPrimary }]}
                    numberOfLines={2}
                  >
                    {title}
                  </Text>
                  {subtitle ? (
                    <Text
                      selectable={false}
                      style={[styles.subtitle, { color: colors.textSecondary }]}
                      numberOfLines={2}
                    >
                      {subtitle}
                    </Text>
                  ) : null}
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Tutup ${title}`}
                  disabled={dismissDisabled}
                  onPress={requestClose}
                  style={({ pressed }) => [
                    styles.closeBtn,
                    { backgroundColor: colors.surfaceMuted },
                    pressed && styles.pressed,
                  ]}
                >
                  <X size={16} color={colors.textPrimary} strokeWidth={2.2} />
                </Pressable>
              </View>
            </View>

            <View
              {...(allowBodyDrag ? bodyPanHandlers : undefined)}
              style={[styles.body, useCustomHeight && styles.bodyExpanded]}
            >
              {children}
            </View>

            {footer ? (
              <View {...bodyPanHandlers} style={styles.footer}>
                {footer}
              </View>
            ) : null}
          </Animated.View>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  backdropPress: {
    flex: 1,
  },
  sheetWrapper: {
    width: '100%',
    maxWidth: MaxContentWidth,
  },
  sheet: {
    width: '100%',
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
    borderWidth: 1,
    borderBottomWidth: 0,
    shadowColor: '#0D2336',
    shadowOffset: { width: 0, height: -8 },
    shadowOpacity: 0.14,
    shadowRadius: 24,
    elevation: 16,
  },
  dragZone: {
    paddingTop: 12,
    paddingHorizontal: 18,
    paddingBottom: 12,
  },
  handle: {
    width: 44,
    height: 5,
    borderRadius: Radius.xs,
    alignSelf: 'center',
    marginBottom: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  headerText: {
    flex: 1,
    gap: 3,
  },
  title: {
    fontFamily: FontFamily.displayBold,
    fontSize: 18,
    lineHeight: 23,
  },
  subtitle: {
    fontFamily: FontFamily.sansRegular,
    fontSize: 12.5,
    lineHeight: 17,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    flexShrink: 1,
    paddingHorizontal: 18,
  },
  bodyExpanded: {
    flex: 1,
  },
  footer: {
    paddingHorizontal: 18,
    paddingTop: 12,
  },
  pressed: {
    opacity: 0.7,
  },
});

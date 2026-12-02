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
  const [panHandlers, setPanHandlers] = useState<GestureResponderHandlers>({});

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
  const onCloseRef = useRef(onClose);
  const fullHeightRef = useRef(fullHeight);
  const resolvedMaxHeightRef = useRef(resolvedMaxHeight);
  const dismissDisabledRef = useRef(dismissDisabled);

  useEffect(() => {
    onCloseRef.current = onClose;
    fullHeightRef.current = fullHeight;
    resolvedMaxHeightRef.current = resolvedMaxHeight;
    dismissDisabledRef.current = dismissDisabled;
  }, [dismissDisabled, fullHeight, onClose, resolvedMaxHeight]);

  if (visible !== prevVisible) {
    setPrevVisible(visible);
    if (visible) {
      setMounted(true);
      setUseCustomHeight(false);
    }
  }

  useEffect(() => {
    const responder = PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_, gesture) => {
        if (Math.abs(gesture.dy) <= 6 || Math.abs(gesture.dy) <= Math.abs(gesture.dx)) {
          return false;
        }
        if (dismissDisabledRef.current && !isExpandedRef.current && gesture.dy > 0) {
          return false;
        }
        return true;
      },
      onPanResponderGrant: () => {
        dragModeRef.current = 'none';
        dragStartHeightRef.current =
          currentSheetHeightRef.current || resolvedMaxHeightRef.current;
      },
      onPanResponderMove: (_, gesture) => {
        const targetFullHeight = fullHeightRef.current;
        const targetMaxHeight = resolvedMaxHeightRef.current;

        if (!isExpandedRef.current) {
          if (gesture.dy < 0) {
            dragModeRef.current = 'resize';
            const startH = dragStartHeightRef.current;
            const nextH = Math.min(targetFullHeight, Math.max(startH, startH - gesture.dy));
            animatedHeight.setValue(nextH);
            if (!useCustomHeightRef.current) {
              useCustomHeightRef.current = true;
              setUseCustomHeight(true);
            }
            translateY.setValue(0);
          } else if (gesture.dy > 0) {
            if (dismissDisabledRef.current) {
              return;
            }
            if (dragModeRef.current === 'resize') {
              animatedHeight.setValue(dragStartHeightRef.current);
            }
            dragModeRef.current = 'dismiss';
            translateY.setValue(gesture.dy);
          }
          return;
        }

        const collapsedH = Math.min(
          naturalHeightRef.current || targetMaxHeight,
          targetMaxHeight,
        );
        if (gesture.dy > 0) {
          dragModeRef.current = 'resize';
          const rawH = targetFullHeight - gesture.dy;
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
      },
      onPanResponderRelease: (_, gesture) => {
        const targetFullHeight = fullHeightRef.current;
        const targetMaxHeight = resolvedMaxHeightRef.current;
        const mode = dragModeRef.current;
        dragModeRef.current = 'none';

        if (!isExpandedRef.current) {
          if (mode === 'resize') {
            if (-gesture.dy > 60 || gesture.vy < -0.5) {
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
            if (!dismissDisabledRef.current && (gesture.dy > 72 || gesture.vy > 0.65)) {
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
        if (gesture.dy > 72 || gesture.vy > 0.65) {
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
      },
      onPanResponderTerminate: () => {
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
      },
    });
    setPanHandlers(responder.panHandlers);
  }, [animatedHeight, translateY, useNativeDriver]);

  useEffect(() => {
    if (visible) {
      isExpandedRef.current = false;
      useCustomHeightRef.current = false;
      dragModeRef.current = 'none';
      naturalHeightRef.current = 0;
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
    } else if (mounted) {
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
  }, [backdropOpacity, mounted, translateY, useNativeDriver, visible, windowHeight]);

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
              transform: [{ translateY }],
            },
            useCustomHeight ? { height: animatedHeight } : null,
          ]}
        >
          <View {...panHandlers} style={styles.dragZone}>
            <View style={[styles.handle, { backgroundColor: colors.borderStrong }]} />
            <View style={styles.header}>
              <View style={styles.headerText}>
                <Text style={[styles.title, { color: colors.textPrimary }]} numberOfLines={2}>
                  {title}
                </Text>
                {subtitle ? (
                  <Text style={[styles.subtitle, { color: colors.textSecondary }]} numberOfLines={2}>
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

          <View style={[styles.body, useCustomHeight && styles.bodyExpanded]}>{children}</View>

          {footer ? <View style={styles.footer}>{footer}</View> : null}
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
  sheet: {
    width: '100%',
    maxWidth: MaxContentWidth,
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
    borderWidth: 1,
    borderBottomWidth: 0,
    paddingHorizontal: 18,
    paddingTop: 10,
    shadowColor: '#0D2336',
    shadowOffset: { width: 0, height: -8 },
    shadowOpacity: 0.14,
    shadowRadius: 24,
    elevation: 16,
  },
  dragZone: {
    paddingBottom: 12,
  },
  handle: {
    width: 38,
    height: 4,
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
  },
  bodyExpanded: {
    flex: 1,
  },
  footer: {
    paddingTop: 12,
  },
  pressed: {
    opacity: 0.7,
  },
});

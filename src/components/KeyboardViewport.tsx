import { useEffect, useRef, useState } from 'react';
import type { ComponentRef } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, StyleSheet, View } from 'react-native';
import type { ViewProps } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { SafeAreaViewProps } from 'react-native-safe-area-context';

export function KeyboardViewport({ style, ...props }: ViewProps) {
  const [webFrame, setWebFrame] = useState<{ height: number; top: number }>();
  const [androidInset, setAndroidInset] = useState(0);
  const view = useRef<ComponentRef<typeof View>>(null);

  // With edge-to-edge (and in translucent modals) Android no longer resizes the window for the
  // keyboard, so pad the viewport by however much the keyboard actually covers it.
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const show = Keyboard.addListener('keyboardDidShow', event => {
      const keyboardTop = event.endCoordinates.screenY;
      view.current?.measureInWindow((_, y, __, height) => {
        setAndroidInset(Math.max(0, Math.round(y + height - keyboardTop)));
      });
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => setAndroidInset(0));
    return () => { show.remove(); hide.remove(); };
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const viewport = window.visualViewport;
    if (!viewport) return;

    function update() {
      if (!viewport) return;
      const { height, offsetTop: top, scale } = viewport;
      setWebFrame(previous => {
        if (scale !== 1 || height >= window.innerHeight - 1) return undefined;
        return previous?.height === height && previous.top === top ? previous : { height, top };
      });
    }

    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
    };
  }, []);

  if (Platform.OS === 'ios') {
    return <KeyboardAvoidingView {...props} style={style} behavior="padding" />;
  }
  return <View {...props} ref={view} collapsable={false}
    style={[style, webFrame && { ...webFrame, flex: 0 }, androidInset > 0 && { paddingBottom: androidInset }]} />;
}

export function KeyboardSafeAreaView(props: SafeAreaViewProps) {
  return <KeyboardViewport style={styles.fill}>
    <SafeAreaView {...props} />
  </KeyboardViewport>;
}

const styles = StyleSheet.create({ fill: { flex: 1 } });

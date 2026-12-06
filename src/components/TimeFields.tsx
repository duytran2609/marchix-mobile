import { useState } from 'react';
import { Keyboard, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import type { GestureResponderEvent } from 'react-native';
import { createThemedStyles } from '../theme/theme';
import { PopupAction } from './PopupBody';
import { PopupHeader } from './PopupHeader';
import { KeyboardSafeAreaView } from './KeyboardViewport';
import { ToastLayer } from './Toast';

const DIAL = 240;
const RADIUS = DIAL / 2;
const OUTER = RADIUS - 24;
const INNER = RADIUS - 66;
const pad = (n: number) => String(n).padStart(2, '0');

type Mode = 'hour' | 'minute';

export function TimeFields({ label, value, disabled, compact, duration, required, onChange }: {
  label: string; value: string; disabled: boolean; compact?: boolean; duration?: boolean; required?: boolean;
  onChange: (value: string) => void;
}) {
  const styles = useStyles();
  const [open, setOpen] = useState(false);
  const [hour, setHour] = useState<number | null>(null);
  const [minute, setMinute] = useState(0);
  const [mode, setMode] = useState<Mode>('hour');
  const [parsedHour = '', parsedMinute = ''] = value.split(':');
  const close = () => setOpen(false);

  function show() {
    Keyboard.dismiss();
    setHour(parsedHour === '' ? null : Number(parsedHour));
    setMinute(parsedMinute === '' ? 0 : Number(parsedMinute));
    setMode('hour');
    setOpen(true);
  }
  function commit() {
    onChange(hour === null ? '' : `${pad(hour)}:${duration && hour === 24 ? '00' : pad(minute)}`);
    close();
  }
  function pick(event: GestureResponderEvent, release: boolean) {
    const dx = event.nativeEvent.locationX - RADIUS;
    const dy = event.nativeEvent.locationY - RADIUS;
    const angle = (Math.atan2(dx, -dy) * 180 / Math.PI + 360) % 360;
    if (mode === 'hour') {
      const slot = Math.round(angle / 30) % 12;
      setHour(Math.hypot(dx, dy) < (OUTER + INNER) / 2 ? 12 + slot : slot);
      if (release) setMode('minute');
    } else {
      setMinute(Math.round(angle / 6) % 60);
    }
  }

  const fullDay = !!duration && hour === 24;
  const selectedAngle = mode === 'hour' ? ((hour ?? 0) % 12) * 30 : minute * 6;
  const handRadius = mode === 'hour' ? ((hour ?? 0) >= 12 && hour !== null ? INNER : OUTER) : OUTER;
  const display = value || 'Chọn giờ';
  const shortDisplay = value || '--:--';
  const marks = mode === 'hour'
    ? [...Array.from({ length: 12 }, (_, i) => ({ text: pad(i), at: i * 30, r: OUTER, active: hour === i })),
      ...Array.from({ length: 12 }, (_, i) => ({ text: String(12 + i), at: i * 30, r: INNER, active: hour === 12 + i }))]
    : Array.from({ length: 12 }, (_, i) => ({ text: pad(i * 5), at: i * 30, r: OUTER, active: minute === i * 5 }));
  const onFiveMark = mode === 'minute' && minute % 5 === 0;

  return <>
    <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${display}`} aria-expanded={open && !disabled}
      disabled={disabled} onPress={show}
      style={[styles.trigger, compact && styles.compact, !!value && styles.selected, disabled && styles.disabled]}>
      <View aria-hidden style={styles.icon}>
        <View style={styles.handLong} />
        <View style={styles.handShort} />
      </View>
      <Text numberOfLines={1} style={[styles.triggerText, !value && styles.placeholder]}>{compact ? shortDisplay : display}</Text>
    </Pressable>
    {open && !disabled && <Modal transparent statusBarTranslucent navigationBarTranslucent onRequestClose={close}>
      <KeyboardSafeAreaView style={styles.overlay}>
        <Pressable accessible={false} aria-hidden tabIndex={-1} style={StyleSheet.absoluteFill} onPress={close} />
        <View role="dialog" accessibilityLabel={label} accessibilityViewIsModal style={styles.panel}>
          <PopupHeader title={label} closeLabel={`Đóng ${label.toLowerCase()}`} onClose={close} inset={false} />
          <View style={styles.readout}>
            <Pressable accessibilityRole="button" accessibilityLabel={`Giờ: ${hour === null ? 'chưa chọn' : pad(hour)}`}
              aria-pressed={mode === 'hour'} onPress={() => setMode('hour')}
              style={[styles.part, mode === 'hour' && styles.partActive]}>
              <Text style={[styles.partText, mode === 'hour' && styles.partTextActive]}>{hour === null ? '--' : pad(hour)}</Text>
            </Pressable>
            <Text style={styles.colon}>:</Text>
            <Pressable accessibilityRole="button" accessibilityLabel={`Phút: ${pad(fullDay ? 0 : minute)}`}
              aria-pressed={mode === 'minute'} disabled={fullDay} onPress={() => setMode('minute')}
              style={[styles.part, mode === 'minute' && styles.partActive, fullDay && styles.disabled]}>
              <Text style={[styles.partText, mode === 'minute' && styles.partTextActive]}>{pad(fullDay ? 0 : minute)}</Text>
            </Pressable>
          </View>
          <View accessibilityLabel={mode === 'hour' ? 'Mặt đồng hồ chọn giờ' : 'Mặt đồng hồ chọn phút'}
            style={styles.dial}
            onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true}
            onResponderGrant={event => pick(event, false)} onResponderMove={event => pick(event, false)}
            onResponderRelease={event => pick(event, true)}>
            {(mode === 'minute' || hour !== null) && <View pointerEvents="none" style={[styles.handBox, { transform: [{ rotate: `${selectedAngle}deg` }] }]}>
              <View style={[styles.hand, { height: handRadius }]} />
              <View style={[styles.knob, { top: RADIUS - handRadius - 16 }, !onFiveMark && mode === 'minute' && styles.knobFine]} />
            </View>}
            <View pointerEvents="none" style={styles.center} />
            {marks.map(mark => {
              const rad = mark.at * Math.PI / 180;
              return <View key={`${mark.r}-${mark.text}`} pointerEvents="none"
                style={[styles.mark, { left: RADIUS + mark.r * Math.sin(rad) - 16, top: RADIUS - mark.r * Math.cos(rad) - 16 }]}>
                <Text style={[styles.markText, mark.r === INNER && styles.markInner, mark.active && styles.markActive]}>{mark.text}</Text>
              </View>;
            })}
          </View>
          {duration && mode === 'hour' && <PopupAction secondary selected={hour === 24} label="Cả ngày (24 giờ)"
            onPress={() => { setHour(24); setMinute(0); }} />}
          <View style={styles.actions}>
            {!duration && !required && <PopupAction secondary label="Xóa" style={styles.action}
              onPress={() => { onChange(''); close(); }} />}
            <PopupAction label="Xong" style={styles.action} disabled={hour === null} onPress={commit} />
          </View>
        </View>
        <ToastLayer safeAreaApplied />
      </KeyboardSafeAreaView>
    </Modal>}
  </>;
}

const useStyles = createThemedStyles(colors => StyleSheet.create({
  trigger: { minWidth: 0, minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: 8, paddingHorizontal: 10, borderWidth: 1, borderColor: colors.line, borderRadius: 9, backgroundColor: colors.paper },
  compact: { flex: 1, minWidth: 110 },
  selected: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
  disabled: { opacity: 0.5 },
  triggerText: { color: colors.ink, fontSize: 14, fontWeight: '600' },
  placeholder: { color: colors.muted, fontWeight: '500' },
  icon: { width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: colors.accent },
  handLong: { position: 'absolute', left: 6, top: 2, width: 2, height: 6, backgroundColor: colors.accent },
  handShort: { position: 'absolute', left: 7, top: 7, width: 5, height: 2, backgroundColor: colors.accent },
  overlay: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 16, backgroundColor: 'rgba(33, 25, 53, 0.4)' },
  panel: { width: '100%', maxWidth: 340, maxHeight: '100%', flexShrink: 1, padding: 14, gap: 12, alignItems: 'stretch',
    borderRadius: 14, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.paper },
  readout: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 },
  part: { minWidth: 72, minHeight: 56, alignItems: 'center', justifyContent: 'center', borderRadius: 10,
    backgroundColor: colors.surfaceMuted },
  partActive: { backgroundColor: colors.accentSoft, borderWidth: 1, borderColor: colors.accent },
  partText: { color: colors.muted, fontSize: 34, fontWeight: '600' },
  partTextActive: { color: colors.accent },
  colon: { color: colors.ink, fontSize: 34, fontWeight: '600' },
  dial: { width: DIAL, height: DIAL, alignSelf: 'center', borderRadius: RADIUS, backgroundColor: colors.surfaceMuted },
  handBox: { position: 'absolute', left: 0, top: 0, width: DIAL, height: DIAL },
  hand: { position: 'absolute', left: RADIUS - 1, bottom: RADIUS, width: 2, backgroundColor: colors.accent },
  knob: { position: 'absolute', left: RADIUS - 16, width: 32, height: 32, borderRadius: 16, backgroundColor: colors.accent },
  knobFine: { left: RADIUS - 4, width: 8, height: 8, borderRadius: 4, marginTop: 12, marginLeft: 0 },
  center: { position: 'absolute', left: RADIUS - 3, top: RADIUS - 3, width: 6, height: 6, borderRadius: 3, backgroundColor: colors.accent },
  mark: { position: 'absolute', width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  markText: { color: colors.ink, fontSize: 15, fontWeight: '500' },
  markInner: { fontSize: 13, color: colors.muted },
  markActive: { color: colors.onAccent, fontWeight: '800' },
  actions: { flexDirection: 'row', gap: 8 },
  action: { flex: 1 },
}));

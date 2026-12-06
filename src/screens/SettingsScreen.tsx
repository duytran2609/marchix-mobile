import Constants from 'expo-constants';
import { useRef, useState } from 'react';
import type { ComponentRef, ReactNode } from 'react';
import { Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Button } from '../components/Button';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useRememberAccounts } from '../features/settings/rememberAccountsSetting';
import { PageHeader } from '../components/PageHeader';
import { TextInput } from '../components/TextInput';
import { useToast } from '../components/Toast';
import { AdminSettings } from '../features/settings/AdminSettings';
import { PermissionSettings } from '../features/settings/PermissionSettings';
import { SettingsPage } from '../features/settings/SettingsPage';
import { SettingsSwitch } from '../features/settings/SettingsSwitch';
import { UserGuidePopup } from '../features/settings/UserGuide';
import { maxReminderDays, parseReminderDays, reminderOptions } from '../features/settings/reminderSettings';
import type { useReminderSettings } from '../features/settings/reminderSettings';
import { streakOptions } from '../features/settings/attendanceStreakSettings';
import type { useAttendanceStreakSettings } from '../features/settings/attendanceStreakSettings';
import type { usePinningEnabled } from '../navigation/usePinnedTabs';
import { useInformationStyles, useScreenStyles } from '../theme/screenStyles';
import { lightColors, useTheme } from '../theme/theme';
import type { ThemeMode } from '../theme/theme';

const appearanceOptions = [
  { value: 'system', label: 'Hệ thống', icon: 'monitor' },
  { value: 'light', label: 'Sáng', icon: '☀︎' },
  { value: 'dark', label: 'Tối', icon: '☾' },
] as const satisfies readonly { value: ThemeMode; label: string; icon: string }[];

const generalTab = { id: 'general', tabLabel: 'Chung' } as const;
const adminTabs = [
  { id: 'members', tabLabel: 'Tài khoản', label: 'Tài khoản đăng nhập', description: 'Quản lý tài khoản, vai trò và quyền truy cập.' },
  { id: 'permissions', tabLabel: 'Phân quyền', label: 'Phân quyền', description: 'Cấp quyền mặc định theo vai trò hoặc thiết lập riêng cho từng tài khoản.' },
  { id: 'recurring', tabLabel: 'Chi cố định', label: 'Chi phí cố định hằng tháng', description: 'Thiết lập các khoản chi định kỳ và tạo khoản chi cho tháng hiện tại.' },
  { id: 'work', tabLabel: 'Công & việc', label: 'Chấm công & công việc', description: 'Thiết lập lịch làm việc, quy tắc chấm công, nhắc qua email và duyệt công việc.' },
  { id: 'budget', tabLabel: 'Ngân sách', label: 'Ngân sách chi hằng tháng theo nhóm', description: 'Đặt hạn mức chi theo nhóm để nhận cảnh báo ngân sách.' },
  { id: 'payroll', tabLabel: 'Lương & BH', label: 'Lương & bảo hiểm', description: 'Thiết lập các thông số tính lương và tỷ lệ đóng bảo hiểm.' },
] as const;
const allTabs = [generalTab, ...adminTabs] as const;
const reminderChoices = [...reminderOptions, { value: 'custom', label: 'Tùy chỉnh' }] as const;

const firebaseModeLabels: Record<string, string> = {
  pilot: 'Chạy thử (Pilot)',
  staging: 'Thử nghiệm (Staging)',
  emulator: 'Cục bộ (Emulator)',
};

function operatingSystem() {
  if (Platform.OS === 'android') return 'Android';
  if (Platform.OS === 'ios') return 'iOS';
  if (Platform.OS === 'web' && typeof navigator !== 'undefined') {
    const { userAgent, maxTouchPoints } = navigator;
    if (/Android/i.test(userAgent)) return 'Android';
    if (/iPhone|iPad|iPod/i.test(userAgent) || (/Macintosh/i.test(userAgent) && maxTouchPoints > 1)) return 'iOS';
    if (/Windows/i.test(userAgent)) return 'Windows';
    if (/Macintosh/i.test(userAgent)) return 'macOS';
    if (/CrOS/i.test(userAgent)) return 'ChromeOS';
    if (/Linux/i.test(userAgent)) return 'Linux';
  }
  return 'Chưa xác định';
}

function Options<T extends string>({ label, options, value, disabled, onSelect, tiles }: {
  label: string;
  options: readonly { value: T; label: string; icon?: string }[];
  value: T;
  disabled: boolean;
  onSelect: (value: T) => Promise<void>;
  tiles?: boolean;
}) {
  const styles = useScreenStyles();
  const { colors } = useTheme();
  const showToast = useToast();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.choices}>
      {options.map(option => {
        const checked = option.value === value;
        return (
          <Pressable key={option.value} accessibilityRole="radio" accessibilityLabel={option.label}
            aria-checked={checked} aria-disabled={disabled}
            disabled={disabled}
            style={({ pressed }) => [styles.choice, option.icon && (tiles ? optionStyles.tile : optionStyles.withIcon),
              checked && styles.selected, (pressed || disabled) && styles.dimmed]}
            onPress={() => void onSelect(option.value).catch(() =>
              showToast('Chưa lưu được cài đặt. Vui lòng thử lại.', 'error'))}>
            {option.icon === 'monitor' ? (
              <View aria-hidden style={[optionStyles.monitor, tiles && optionStyles.tileMonitor]}>
                <View style={[optionStyles.monitorScreen, { borderColor: colors.ink }]} />
                <View style={[optionStyles.monitorStem, { backgroundColor: colors.ink }]} />
                <View style={[optionStyles.monitorBase, { backgroundColor: colors.ink }]} />
              </View>
            ) : option.icon && (
              <Text aria-hidden style={[styles.label, optionStyles.icon, tiles && optionStyles.tileIcon]}>{option.icon}</Text>
            )}
            <Text style={[styles.label, styles.metadataValue]}>{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function ReminderTimingOptions({ reminders }: { reminders: ReturnType<typeof useReminderSettings> }) {
  const styles = useScreenStyles();
  const showToast = useToast();
  const [draft, setDraft] = useState<string | null>(null);
  const preset = reminderOptions.find(option => Number(option.value) === reminders.timing);
  const choice = draft !== null ? 'custom' : (preset?.value ?? 'custom');
  const input = draft ?? String(reminders.timing);
  const days = parseReminderDays(input.trim());
  const canSave = reminders.ready && days !== null && days > 0 && days !== reminders.timing;

  async function saveTiming(timing: number) {
    try {
      await reminders.setTiming(timing);
      showToast(timing === 0 ? 'Đã đặt nhắc việc vào đúng ngày đến hạn.' : `Đã đặt nhắc việc trước hạn ${timing} ngày.`);
      return true;
    } catch {
      showToast('Chưa lưu được thời điểm nhắc hạn. Vui lòng thử lại.', 'error');
      return false;
    }
  }

  async function saveCustom() {
    if (!canSave) return;
    if (await saveTiming(days)) {
      setDraft(current => current === draft ? null : current);
    }
  }

  return (
    <>
      <Options label="Thời điểm nhắc hạn" options={reminderChoices} value={choice}
        disabled={!reminders.ready} onSelect={async value => {
          if (value === 'custom') {
            setDraft(current => current ?? (reminders.timing > 0 ? String(reminders.timing) : ''));
            return;
          }
          setDraft(null);
          const timing = Number(value);
          if (timing !== reminders.timing) await saveTiming(timing);
        }} />
      {choice === 'custom' && (
        <View style={styles.stack}>
          <Text style={styles.label}>Số ngày trước hạn</Text>
          <View style={optionStyles.customTimingRow}>
            <TextInput accessibilityLabel="Số ngày trước hạn" inputMode="numeric" keyboardType="number-pad"
              value={input} onChangeText={setDraft}
              style={[styles.input, optionStyles.customTimingInput]} />
            <Button label="Lưu thời điểm" disabled={!canSave} onPress={() => void saveCustom()} />
          </View>
          <Text style={styles.muted}>Nhập số ngày từ 1 đến {maxReminderDays}.</Text>
        </View>
      )}
    </>
  );
}

export function SettingsScreen({ reminders, attendanceStreak, pinning, isAdmin, email, onLogoutAll }: {
  onLogoutAll: () => Promise<void>;
  reminders: ReturnType<typeof useReminderSettings>;
  attendanceStreak: ReturnType<typeof useAttendanceStreakSettings>;
  pinning: ReturnType<typeof usePinningEnabled>;
  isAdmin: boolean;
  email: string;
}) {
  const theme = useTheme();
  const styles = useScreenStyles();
  const information = useInformationStyles();
  const showToast = useToast();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const [selectedTab, setSelectedTab] = useState<typeof allTabs[number]['id']>(generalTab.id);
  const [showGuide, setShowGuide] = useState(false);
  const rememberAccounts = useRememberAccounts();
  const [logoutAllState, setLogoutAllState] = useState<'closed' | 'confirm' | 'pending'>('closed');
  const [logoutAllError, setLogoutAllError] = useState('');
  const { width } = useWindowDimensions();
  // Phones show the admin tabs as an even 3-column grid instead of a ragged wrap.
  const gridTabs = isAdmin && width < 600;
  const adminTab = isAdmin ? adminTabs.find(tab => tab.id === selectedTab) : undefined;
  const activeTab = adminTab ?? generalTab;

  function openManagementWeb() {
    void Linking.openURL('https://quanly.marchix.vn/').catch(() =>
      showToast('Không mở được trang quản lý Marchix. Vui lòng thử lại.', 'error'));
  }

  function scrollTop() {
    scroll.current?.scrollTo({ y: 0, animated: false });
  }

  const header = (
    <>
      <PageHeader title="Cài đặt" />
      <View accessibilityRole="tablist" accessibilityLabel="Nhóm cài đặt"
        style={[tabStyles.row, { backgroundColor: theme.colors.surfaceMuted }]}>
        {(isAdmin ? allTabs : [generalTab]).map(tab => {
          const selected = tab.id === activeTab.id;
          return (
            <Pressable key={tab.id} accessibilityRole="tab" aria-selected={selected}
              onPress={() => { setSelectedTab(tab.id); scrollTop(); }}
              style={[tabStyles.tab, gridTabs && tabStyles.gridTab, selected && { backgroundColor: theme.colors.paper }]}>
              <Text style={[tabStyles.label, { color: theme.colors.muted },
                selected && { color: theme.colors.accent, fontWeight: '800' }]}>
                {tab.tabLabel}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </>
  );

  if (adminTab) {
    const panelHeader = <>
      <Text accessibilityRole="header" style={styles.cardTitle}>{adminTab.label}</Text>
      <Text style={styles.muted}>{adminTab.description}</Text>
    </>;
    const renderPage = (content: ReactNode, saveButton?: ReactNode) => (
      <SettingsPage scroll={scroll} header={header} panelHeader={panelHeader} saveButton={saveButton}>
        {content}
      </SettingsPage>
    );
    return adminTab.id === 'permissions'
      ? <PermissionSettings key={adminTab.id} email={email} renderPage={renderPage} />
      : <AdminSettings key={adminTab.id} tab={adminTab.id} email={email} onScrollTop={scrollTop} renderPage={renderPage} />;
  }

  const environment = firebaseModeLabels[process.env.EXPO_PUBLIC_FIREBASE_MODE ?? ''];
  const appInformation: [string, string][] = [
    ['Ứng dụng', 'MarHub'],
    ['Phiên bản', Constants.expoConfig?.version ?? 'Chưa xác định'],
    ...(environment ? [['Môi trường', environment] as [string, string]] : []),
    ['Hệ điều hành', operatingSystem()],
  ];

  return (
    <SettingsPage scroll={scroll} header={header}>
      <View style={styles.panel}>
        <Text accessibilityRole="header" style={styles.cardTitle}>Chế độ hiển thị</Text>
        <Options label="Chế độ hiển thị" options={appearanceOptions} value={theme.mode}
          disabled={!theme.ready} onSelect={theme.setMode} tiles />
      </View>
      <View style={[styles.panel, optionStyles.switchRow]}>
        <View style={optionStyles.switchText}>
          <Text accessibilityRole="header" style={styles.cardTitle}>Ghim mục yêu thích</Text>
          <Text style={styles.muted}>Ghim các mục từ menu vào thanh điều hướng dưới.</Text>
        </View>
        <SettingsSwitch label="Ghim mục yêu thích" disabled={!pinning.ready} checked={pinning.value}
          onChange={value => void pinning.save(value).catch(() =>
            showToast('Chưa lưu được cài đặt. Vui lòng thử lại.', 'error'))} />
      </View>
      <View style={optionStyles.section}>
        <Text accessibilityRole="header" style={[styles.label, optionStyles.sectionTitle]}>Nhắc nhở</Text>
        <View style={[styles.panel, optionStyles.group]}>
          <View style={optionStyles.groupRow}>
            <View style={optionStyles.switchRow}>
              <View style={optionStyles.switchText}>
                <Text accessibilityRole="header" style={[styles.body, optionStyles.rowTitle]}>Nhắc hạn công việc</Text>
                <Text style={styles.muted}>Nhắc việc được giao sắp đến hạn và quá hạn trên chuông theo giờ Việt Nam. Việc sắp đến hạn cũng hiển thị trong tab Công việc.</Text>
              </View>
              <SettingsSwitch label="Nhắc hạn công việc" disabled={!reminders.ready} checked={reminders.enabled}
                onChange={enabled => void reminders.setEnabled(enabled).then(() =>
                  showToast(enabled ? 'Đã bật nhắc hạn công việc trên chuông.' : 'Đã tắt nhắc hạn công việc trên chuông.'),
                () => showToast('Chưa lưu được cài đặt nhắc hạn. Vui lòng thử lại.', 'error'))} />
            </View>
            {reminders.enabled && <ReminderTimingOptions reminders={reminders} />}
          </View>
          <View style={[optionStyles.groupRow, optionStyles.groupDivider, { borderTopColor: theme.colors.line }]}>
            <View style={optionStyles.switchRow}>
              <View style={optionStyles.switchText}>
                <Text accessibilityRole="header" style={[styles.body, optionStyles.rowTitle]}>Nhắc chuyên cần</Text>
                <Text style={styles.muted}>Nhắc khi bạn quên chấm công nhiều ngày làm việc liên tiếp. Nhắc hiển thị khi đăng nhập.</Text>
              </View>
              <SettingsSwitch label="Nhắc chuyên cần" disabled={!attendanceStreak.ready} checked={attendanceStreak.enabled}
                onChange={enabled => void attendanceStreak.setEnabled(enabled).then(() =>
                  showToast(enabled ? 'Đã bật nhắc chuyên cần.' : 'Đã tắt nhắc chuyên cần.'),
                () => showToast('Chưa lưu được cài đặt. Vui lòng thử lại.', 'error'))} />
            </View>
            {attendanceStreak.enabled && <>
              <Text style={styles.label}>Nhắc khi quên chấm công liên tiếp</Text>
              <Options label="Số ngày quên chấm công liên tiếp" options={streakOptions}
                value={String(attendanceStreak.days) as typeof streakOptions[number]['value']}
                disabled={!attendanceStreak.ready} onSelect={days => attendanceStreak.setDays(Number(days))} />
            </>}
          </View>
        </View>
      </View>
      <View style={optionStyles.section}>
        <Text accessibilityRole="header" style={[styles.label, optionStyles.sectionTitle]}>Bảo mật</Text>
        <View style={[styles.panel, optionStyles.group]}>
          <View style={optionStyles.groupRow}>
            <View style={optionStyles.switchRow}>
              <View style={optionStyles.switchText}>
                <Text accessibilityRole="header" style={[styles.body, optionStyles.rowTitle]}>Lưu thông tin đăng nhập</Text>
                <Text style={styles.muted}>Cho phép thiết bị này nhớ các tài khoản đã đăng nhập gần đây để đăng nhập nhanh lần sau.</Text>
              </View>
              <SettingsSwitch label="Lưu thông tin đăng nhập" disabled={!rememberAccounts.ready} checked={rememberAccounts.enabled}
                onChange={enabled => void rememberAccounts.setEnabled(enabled).then(() =>
                  showToast(enabled ? 'Đã bật lưu thông tin đăng nhập.' : 'Đã tắt và xóa thông tin đăng nhập đã lưu trên thiết bị.'),
                () => showToast('Chưa lưu được cài đặt. Vui lòng thử lại.', 'error'))} />
            </View>
          </View>
          <View style={[optionStyles.groupRow, optionStyles.groupDivider, { borderTopColor: theme.colors.line }]}>
            <View style={optionStyles.switchText}>
              <Text accessibilityRole="header" style={[styles.body, optionStyles.rowTitle]}>Đăng xuất tất cả tài khoản</Text>
              <Text style={styles.muted}>Đăng xuất tài khoản hiện tại và xóa mọi tài khoản đã lưu trên thiết bị này.</Text>
            </View>
            <Button label="Đăng xuất tất cả" secondary danger onPress={() => { setLogoutAllError(''); setLogoutAllState('confirm'); }} />
          </View>
        </View>
      </View>
      {logoutAllState !== 'closed' && <Modal visible transparent animationType="fade"
        onRequestClose={() => { if (logoutAllState !== 'pending') setLogoutAllState('closed'); }}>
        <ConfirmDialog label="Xác nhận đăng xuất tất cả tài khoản" title="Đăng xuất tất cả tài khoản?"
          message="Bạn sẽ được đăng xuất và các tài khoản đã lưu trên thiết bị này sẽ bị xóa. Lần sau bạn cần đăng nhập lại."
          action="Đăng xuất tất cả" pendingAction="Đang đăng xuất…" pending={logoutAllState === 'pending'} error={logoutAllError}
          onCancel={() => { if (logoutAllState !== 'pending') setLogoutAllState('closed'); }}
          onConfirm={() => {
            setLogoutAllState('pending');
            onLogoutAll().catch(() => {
              setLogoutAllError('Chưa đăng xuất được. Vui lòng thử lại.');
              setLogoutAllState('confirm');
            });
          }} />
      </Modal>}
      <View style={styles.panel}>
        <View style={optionStyles.switchText}>
          <Text accessibilityRole="header" style={styles.cardTitle}>Hướng dẫn sử dụng</Text>
          <Text style={styles.muted}>Xem cách dùng các chức năng chính của MarHub.</Text>
        </View>
        <Button label="Mở hướng dẫn sử dụng" style={optionStyles.solidButton} labelStyle={optionStyles.solidLabel}
          onPress={() => setShowGuide(true)} />
      </View>
      {showGuide && <UserGuidePopup onClose={() => setShowGuide(false)} />}
      <View style={optionStyles.section}>
        <Text accessibilityRole="header" style={[styles.label, optionStyles.sectionTitle]}>Thông tin ứng dụng</Text>
        <View style={[styles.panel, optionStyles.group]}>
          {appInformation.map(([label, value], index) => (
            <View key={label} style={[information.row, optionStyles.infoRow, index > 0 && information.divider]}>
              <Text style={[information.label, optionStyles.infoLabel]}>{label}</Text>
              <Text style={information.value}>{value}</Text>
            </View>
          ))}
        </View>
      </View>
      <View style={styles.panel}>
        <Button label="Web Quản lý Marchix ↗" style={optionStyles.solidButton} labelStyle={optionStyles.solidLabel}
          onPress={openManagementWeb} />
      </View>
    </SettingsPage>
  );
}

const optionStyles = StyleSheet.create({
  solidButton: { backgroundColor: lightColors.accent },
  solidLabel: { color: lightColors.onAccent },
  section: { gap: 8 },
  sectionTitle: { paddingHorizontal: 6, fontSize: 14 },
  group: { gap: 0, paddingVertical: 0, paddingHorizontal: 0, overflow: 'hidden' },
  groupRow: { gap: 12, paddingHorizontal: 20, paddingVertical: 16 },
  groupDivider: { borderTopWidth: 1 },
  infoRow: { paddingHorizontal: 20, paddingVertical: 16 },
  infoLabel: { width: undefined, flexShrink: 0, fontWeight: '700' },
  rowTitle: { fontSize: 16, fontWeight: '700' },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  switchText: { flex: 1, gap: 4 },
  customTimingRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  customTimingInput: { flex: 1, minWidth: 0 },
  tile: { flex: 1, minWidth: 0, flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 14 },
  tileMonitor: { transform: [{ scale: 1.6 }], marginVertical: 5 },
  tileIcon: { fontSize: 28, lineHeight: 32 },
  withIcon: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  icon: { fontSize: 16, fontWeight: '400', lineHeight: 18 },
  monitor: { width: 16, height: 18, alignItems: 'center', justifyContent: 'center' },
  monitorScreen: { width: 15, height: 10, borderWidth: 1, borderRadius: 2 },
  monitorStem: { width: 1, height: 2 },
  monitorBase: { width: 7, height: 1 },
});

const tabStyles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, padding: 3, borderRadius: 10 },
  tab: { flexGrow: 1, minHeight: 44, paddingHorizontal: 6, paddingVertical: 8,
    borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  gridTab: { flexGrow: 1, flexBasis: '30%' },
  label: { fontSize: 13, fontWeight: '700', textAlign: 'center' },
});

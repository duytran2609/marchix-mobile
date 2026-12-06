import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { doc, getDoc } from 'firebase/firestore';
import { Button } from '../../components/Button';
import { ClickableCardHeader } from '../../components/CardChevron';
import { EmptyState } from '../../components/EmptyState';
import { KeyboardSafeAreaView } from '../../components/KeyboardViewport';
import { MemberAvatar } from '../../components/MemberAvatar';
import { PaginatedList } from '../../components/PaginatedList';
import { PopupAction, PopupBody } from '../../components/PopupBody';
import { PopupHeader } from '../../components/PopupHeader';
import { SegmentedButtons } from '../../components/SegmentedButtons';
import { ToastLayer, useToast } from '../../components/Toast';
import { db } from '../../services/firebase/firebase';
import { useScreenStyles } from '../../theme/screenStyles';
import { useTheme } from '../../theme/theme';
import { grants } from './adminSettingsFields';
import type { GrantKey } from './adminSettingsFields';
import { loadSettings, ownGrantsOf, roleGrantsOf, saveMemberPermissions, saveRolePermissions } from './adminSettingsStore';
import type { SettingsRow } from './adminSettingsStore';
import { ProjectAccessSettings, projectAccessKey } from './ProjectAccessSettings';
import type { ProjectAccessKind } from './ProjectAccessSettings';
import { SettingsSwitch } from './SettingsSwitch';

type RenderPage = (content: ReactNode, saveButton?: ReactNode) => ReactNode;
type Mode = 'role' | 'account';
const grantKeys = Object.keys(grants) as GrantKey[];
const modes = [{ value: 'role', label: 'Theo vai trò' }, { value: 'account', label: 'Theo tài khoản' }] as const;

function GrantRow({ label, checked, locked, note, disabled, onChange }: {
  label: string; checked: boolean; locked?: boolean; note?: string; disabled: boolean; onChange: (checked: boolean) => void;
}) {
  const ui = useScreenStyles();
  return <View style={styles.grantRow}>
    <View style={styles.grantText}>
      <Text style={ui.body}>{label}</Text>
      {note ? <Text style={ui.muted}>{note}</Text> : null}
    </View>
    <SettingsSwitch label={label} checked={checked} disabled={disabled || locked === true} onChange={onChange} />
  </View>;
}

export function PermissionSettings({ email, renderPage }: { email: string; renderPage: RenderPage }) {
  const ui = useScreenStyles();
  const { colors } = useTheme();
  const toast = useToast();
  const [mode, setMode] = useState<Mode>('role');
  const [members, setMembers] = useState<SettingsRow[]>();
  const [roleDefaults, setRoleDefaults] = useState<string[]>([]);
  const [draft, setDraft] = useState<string[]>([]);
  const [edit, setEdit] = useState<SettingsRow>();
  const [error, setError] = useState(false);
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);

  useEffect(() => {
    let active = true;
    Promise.all([loadSettings('members'), getDoc(doc(db, 'settings', 'permissions'))]).then(([rows, permissions]) => {
      if (!active) return;
      const defaults = roleGrantsOf(permissions.data(), 'staff');
      setMembers(rows);
      setRoleDefaults(defaults);
      setDraft(defaults);
    }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [reload]);

  function refresh() {
    setError(false);
    setMembers(undefined);
    setReload(current => current + 1);
  }

  async function guarded(action: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      await action();
    } catch (failure) {
      toast(failure instanceof Error && !('code' in failure) ? failure.message : 'Không lưu được phân quyền. Kiểm tra kết nối hoặc quyền truy cập.', 'error');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  if (error) return renderPage(<View style={ui.stack}>
    <Text accessibilityRole="alert" style={ui.error}>Không tải được phân quyền. Kiểm tra kết nối hoặc quyền truy cập.</Text>
    <Button label="Thử lại" onPress={refresh} />
  </View>);
  if (!members) return renderPage(<ActivityIndicator accessibilityLabel="Đang tải phân quyền" color={colors.accent} />);

  const staff = members.filter(row => row.data.role !== 'admin');
  const toggle = (key: string, checked: boolean) =>
    setDraft(current => checked ? [...new Set([...current, key])] : current.filter(item => item !== key));
  const changed = draft.length !== roleDefaults.length || draft.some(key => !roleDefaults.includes(key));

  const modeSwitch = <SegmentedButtons label="Kiểu phân quyền" value={mode} choices={modes} onChange={setMode} />;

  if (mode === 'role') {
    const saveButton = <Button label="Lưu phân quyền vai trò" disabled={busy || !changed} onPress={() => void guarded(async () => {
      await saveRolePermissions(email, draft);
      toast(`Đã áp dụng cho ${staff.length} tài khoản Nhân viên.`);
      refresh();
    })} />;
    return renderPage(<View style={ui.stack}>
      {modeSwitch}
      <Text style={ui.muted}>Quyền đặt cho một vai trò sẽ được cấp mặc định cho mọi tài khoản thuộc vai trò đó, kể cả tài khoản mới.</Text>
      <View style={ui.stack}>
        <Text accessibilityRole="header" style={ui.label}>Vai trò Nhân viên ({staff.length} tài khoản)</Text>
        {grantKeys.map(key => <GrantRow key={key} label={grants[key]} checked={draft.includes(key)} disabled={busy}
          onChange={checked => toggle(key, checked)} />)}
      </View>
      <View style={ui.stack}>
        <Text accessibilityRole="header" style={ui.label}>Vai trò Quản trị</Text>
        <Text style={ui.muted}>Quản trị tự động có tất cả các quyền trên.</Text>
      </View>
    </View>, saveButton);
  }

  const memberEditor = edit && <AccountPermissions key={edit.id} row={edit} roleDefaults={roleDefaults}
    onClose={() => setEdit(undefined)} onSaved={() => { setEdit(undefined); toast('Đã lưu phân quyền.'); refresh(); }} />;
  return renderPage(<View style={ui.stack}>
    {modeSwitch}
    <Text style={ui.muted}>Thiết lập thêm quyền riêng cho từng tài khoản. Quyền theo vai trò luôn được giữ.</Text>
    {!members.length ? <EmptyState icon="people" message="Chưa có tài khoản." /> : <PaginatedList items={members}>
      {pageItems => pageItems.map(row => {
        const name = String(row.data.name || row.id);
        const admin = row.data.role === 'admin';
        const count = new Set([...ownGrantsOf(row.data), ...roleGrantsOf({ roles: { staff: roleDefaults } }, row.data.role)]).size;
        return <View key={row.id} style={ui.detailRow}>
          <Pressable accessibilityRole="button" accessibilityLabel={`Phân quyền ${name}`} disabled={admin}
            style={styles.memberRow} onPress={() => setEdit(row)}>
            <MemberAvatar name={name} photoURL={undefined} />
            <View style={styles.grantText}>
              <ClickableCardHeader><Text style={ui.label}>{name}</Text></ClickableCardHeader>
              <Text style={[ui.muted, ui.metadataValue]}>{admin ? 'Quản trị · Toàn quyền' : `Nhân viên · ${count}/${grantKeys.length} quyền`}</Text>
            </View>
          </Pressable>
        </View>;
      })}
    </PaginatedList>}
    {memberEditor}
  </View>);
}

function AccountPermissions({ row, roleDefaults, onClose, onSaved }: {
  row: SettingsRow; roleDefaults: string[]; onClose: () => void; onSaved: () => void;
}) {
  const ui = useScreenStyles();
  const { colors } = useTheme();
  const toast = useToast();
  const [own, setOwn] = useState(() => ownGrantsOf(row.data));
  const [projectAccess, setProjectAccess] = useState(() => new Map<string, boolean>());
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const name = String(row.data.name || row.id);

  async function save() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      await saveMemberPermissions(row.id, own, projectAccess);
      onSaved();
    } catch (failure) {
      toast(failure instanceof Error && !('code' in failure) ? failure.message : 'Không lưu được phân quyền. Kiểm tra kết nối hoặc quyền truy cập.', 'error');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return <Modal visible transparent animationType="fade" onRequestClose={() => { if (!lock.current) onClose(); }}>
    <KeyboardSafeAreaView style={styles.backdrop}>
      <View role="dialog" accessibilityLabel={`Phân quyền ${name}`} accessibilityViewIsModal
        style={[styles.card, { backgroundColor: colors.paper }]}>
        <PopupHeader title={`Phân quyền: ${name}`} closeLabel="Đóng phân quyền tài khoản" disabled={busy} onClose={onClose} />
        <PopupBody contentContainerStyle={styles.body}
          footer={<PopupAction label="Lưu phân quyền" disabled={busy} onPress={() => void save()} />}>
          <View style={ui.stack}>
            <Text style={ui.muted}>{String(row.data.email || row.id)}</Text>
            {grantKeys.map(key => {
              const fromRole = roleDefaults.includes(key);
              return <GrantRow key={key} label={grants[key]} checked={fromRole || own.includes(key)} locked={fromRole}
                note={fromRole ? 'Có sẵn theo vai trò Nhân viên' : undefined} disabled={busy}
                onChange={checked => setOwn(current => checked ? [...new Set([...current, key])] : current.filter(item => item !== key))} />;
            })}
            {(['collaborators', 'fileEditors'] as ProjectAccessKind[]).map(kind => <ProjectAccessSettings key={kind} kind={kind}
              accountEmail={row.id} inheritsPermissions={false} disabled={busy} changes={projectAccess}
              onChange={(projects, checked) => setProjectAccess(current => {
                const next = new Map(current);
                for (const { id, persisted } of projects) {
                  const key = projectAccessKey(id, kind);
                  if (checked === persisted) next.delete(key);
                  else next.set(key, checked);
                }
                return next;
              })} />)}
          </View>
        </PopupBody>
      </View>
      <ToastLayer safeAreaApplied />
    </KeyboardSafeAreaView>
  </Modal>;
}

const styles = StyleSheet.create({
  grantRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  grantText: { flex: 1, minWidth: 0, gap: 2 },
  memberRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  backdrop: { flex: 1, padding: 16, justifyContent: 'center', alignItems: 'center', backgroundColor: '#17102588' },
  card: { width: '100%', maxWidth: 560, maxHeight: '92%', borderRadius: 18, overflow: 'hidden' },
  body: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 20 },
});

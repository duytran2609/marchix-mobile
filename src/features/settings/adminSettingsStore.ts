import { collection, deleteDoc, deleteField, doc, getDoc, getDocs, runTransaction, setDoc, writeBatch } from 'firebase/firestore';
import { db } from '../../services/firebase/firebase';
import { todayInVietnam } from '../tasks/taskDates';
import type { WorkdayWeight } from '../attendance/attendance';
import type { AdminSettingsTab, FieldValues } from './adminSettingsFields';

export type SettingsRow = { id: string; data: Record<string, unknown> };
type DocumentTab = Exclude<AdminSettingsTab, 'members' | 'recurring'>;

export async function loadSettings(tab: AdminSettingsTab): Promise<SettingsRow[]> {
  if (tab === 'members' || tab === 'recurring') {
    const snapshot = await getDocs(collection(db, tab));
    return snapshot.docs.map(row => ({ id: row.id, data: row.data() })).sort((a, b) =>
      tab === 'recurring' ? Number(a.data.day || 0) - Number(b.data.day || 0)
        : String(a.data.name || a.id).localeCompare(String(b.data.name || b.id), 'vi'));
  }
  const snapshot = await getDoc(doc(db, 'settings', tab));
  return [{ id: snapshot.id, data: snapshot.data() ?? {} }];
}

export async function loadProjectChoices() {
  const snapshot = await getDocs(collection(db, 'projects'));
  return [['', 'Không gắn dự án'], ...snapshot.docs.map(row => [row.id, String(row.data().name || row.id)] as const)] as const;
}

export async function saveSettings(tab: DocumentTab, values: FieldValues, email: string,
  overrides: Record<string, WorkdayWeight | null> = {}) {
  const fields = { ...values };
  const metadata = { updatedBy: email, updatedAt: new Date().toISOString() };
  if (tab === 'work') {
    if (values.gpsOn && !values.gpsLat && !values.gpsLng) throw new Error('Cần nhập tọa độ văn phòng khi bật GPS.');
    const days = Object.fromEntries(Array.from({ length: 7 }, (_, day) => {
      const key = `day${day}`;
      delete fields[key];
      return [day, values[key]];
    }));
    const dayOverrides = Object.fromEntries(Object.entries(overrides).map(([day, weight]) => [day, weight ?? deleteField()]));
    await setDoc(doc(db, 'settings', tab), {
      ...fields, days, ...metadata, ...(Object.keys(dayOverrides).length ? { dayOverrides } : {}),
    }, { merge: true });
  } else {
    await setDoc(doc(db, 'settings', tab), tab === 'payroll' ? { ...fields, ...metadata } : fields, { merge: true });
  }
}

export const protectedOwner = 'dungnlt.ops@gmail.com';

const unique = (items: readonly string[]) => [...new Set(items)];

/** Grants the account was given directly; legacy accounts without `ownGrants` treat all stored grants as direct. */
export function ownGrantsOf(data: Record<string, unknown> | undefined): string[] {
  const own = data?.ownGrants ?? data?.grants;
  return Array.isArray(own) ? own.filter((grant): grant is string => typeof grant === 'string') : [];
}

export function roleGrantsOf(data: Record<string, unknown> | undefined, role: unknown): string[] {
  const roles = data?.roles as Record<string, unknown> | undefined;
  const list = role === 'staff' ? roles?.staff : undefined;
  return Array.isArray(list) ? list.filter((grant): grant is string => typeof grant === 'string') : [];
}

export async function saveMember(values: FieldValues, currentEmail: string, id?: string) {
  const email = id ?? String(values.email).toLowerCase();
  if (!id && !/^[^\s/@]+@[^\s/@]+\.[^\s/@]+$/.test(email)) throw new Error('Email không hợp lệ.');
  const ref = doc(db, 'members', email);
  await runTransaction(db, async transaction => {
    const snapshot = await transaction.get(ref);
    const permissions = await transaction.get(doc(db, 'settings', 'permissions'));
    if (!id && snapshot.exists()) throw new Error('Email đã tồn tại. Mở tài khoản hiện có để chỉnh sửa.');
    if (id && !snapshot.exists()) throw new Error('Tài khoản đã thay đổi. Hãy tải lại danh sách.');
    const protectedAccounts = [protectedOwner, currentEmail];
    const protectedAccount = protectedAccounts.includes(email) || protectedAccounts.includes(snapshot.get('email'));
    const role = protectedAccount ? 'admin' : values.role;
    const ownGrants = ownGrantsOf(snapshot.data());
    const access = {
      role, enabled: protectedAccount || values.enabled, ownGrants,
      grants: unique([...ownGrants, ...roleGrantsOf(permissions.data(), role)]),
    };
    if (id) transaction.update(ref, access);
    else transaction.set(ref, { name: values.name, email, ...access });
  });
}

export async function saveMemberPermissions(email: string, ownGrants: readonly string[],
  projectAccess: ReadonlyMap<string, boolean>) {
  const ref = doc(db, 'members', email);
  await runTransaction(db, async transaction => {
    const snapshot = await transaction.get(ref);
    const permissions = await transaction.get(doc(db, 'settings', 'permissions'));
    if (!snapshot.exists()) throw new Error('Tài khoản đã thay đổi. Hãy tải lại danh sách.');
    const role = snapshot.get('role');
    const projectChanges = new Map<string, { view?: boolean; files?: boolean }>();
    if (role !== 'admin') {
      for (const [key, checked] of projectAccess) {
        const files = key.endsWith('::files');
        const projectId = files ? key.slice(0, -'::files'.length) : key;
        projectChanges.set(projectId, { ...projectChanges.get(projectId), [files ? 'files' : 'view']: checked });
      }
    }
    const projects = await Promise.all([...projectChanges].map(async ([projectId, change]) => {
      const project = await transaction.get(doc(db, 'projects', projectId));
      if (!project.exists()) throw new Error('Danh sách dự án đã thay đổi. Hãy mở lại tài khoản để cập nhật.');
      return { project, change };
    }));
    for (const { project, change } of projects) {
      if (project.get('ownerEmail') === email) continue;
      const collaborators: string[] = project.get('collaborators') ?? [];
      const fileEditors: string[] = project.get('fileEditors') ?? [];
      const nextView = change.view ?? collaborators.includes(email);
      const nextFiles = nextView && (change.files ?? fileEditors.includes(email));
      const update: Record<string, string[]> = {};
      if (nextView !== collaborators.includes(email)) {
        update.collaborators = nextView ? [...collaborators, email] : collaborators.filter(member => member !== email);
        if (update.collaborators.length > 50) {
          throw new Error(`Dự án “${project.get('name') || project.id}” đã có tối đa 50 thành viên phối hợp.`);
        }
      }
      if (nextFiles !== fileEditors.includes(email)) {
        update.fileEditors = nextFiles ? [...fileEditors, email] : fileEditors.filter(member => member !== email);
        if (update.fileEditors.length > 50) {
          throw new Error(`Dự án “${project.get('name') || project.id}” đã có tối đa 50 thành viên được thêm/xóa tệp.`);
        }
      }
      if (Object.keys(update).length) transaction.update(project.ref, update);
    }
    const own = unique(ownGrants);
    transaction.update(ref, {
      enabled: snapshot.get('enabled') !== false, // The member rules require an explicit boolean; legacy accounts omit it.
      ownGrants: own, grants: unique([...own, ...roleGrantsOf(permissions.data(), role)]),
    });
  });
}

/** Saves the default grants of the staff role and copies them onto every staff account's effective grants. */
export async function saveRolePermissions(email: string, staffGrants: readonly string[]) {
  const roleGrants = unique(staffGrants);
  await setDoc(doc(db, 'settings', 'permissions'), {
    roles: { staff: roleGrants }, updatedBy: email, updatedAt: new Date().toISOString(),
  });
  const members = (await getDocs(collection(db, 'members'))).docs.filter(row => row.get('role') === 'staff');
  for (let start = 0; start < members.length; start += 400) {
    const batch = writeBatch(db);
    for (const row of members.slice(start, start + 400)) {
      const own = ownGrantsOf(row.data());
      batch.update(row.ref, { enabled: row.get('enabled') !== false, ownGrants: own, grants: unique([...own, ...roleGrants]) });
    }
    await batch.commit();
  }
}

export async function saveRecurring(values: FieldValues, id?: string) {
  const ref = id ? doc(db, 'recurring', id) : doc(collection(db, 'recurring'));
  await runTransaction(db, async transaction => {
    const current = await transaction.get(ref);
    if (id && !current.exists()) throw new Error('Khoản chi đã thay đổi. Hãy tải lại danh sách.');
    transaction.set(ref, values, { merge: true });
  });
}

export async function generateMonthlyExpenses(rows: SettingsRow[], email: string) {
  const month = todayInVietnam().slice(0, 7);
  const active = rows.filter(row => row.data.active !== false);
  const entries = active.map(({ id, data }) => {
    const amount = Number(data.amount);
    if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error(`Kiểm tra số tiền của “${data.name || id}”.`);
    const day = String(Math.min(28, Math.max(1, Math.trunc(Number(data.day)) || 1))).padStart(2, '0');
    return {
      ref: doc(db, 'cash', `cd_${month}_${id}`),
      data: {
        type: 'chi', date: `${month}-${day}`, amount, category: String(data.category || ''), method: 'Chuyển khoản',
        projectId: String(data.projectId || ''), note: `${data.name || id} tháng ${month.slice(5)}/${month.slice(0, 4)}`,
        partyType: String(data.partyType || 'Nhà cung cấp'), partyName: String(data.partyName || ''),
        status: 'Chờ duyệt', createdBy: email, updatedBy: email,
        createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      },
    };
  });
  if (!entries.length) return 0;
  return runTransaction(db, async transaction => {
    const existing = await Promise.all(entries.map(({ ref }) => transaction.get(ref)));
    const missing = entries.filter((_, index) => !existing[index].exists());
    for (const entry of missing) transaction.set(entry.ref, entry.data);
    return missing.length;
  });
}

export function removeRecurring(id: string) {
  return deleteDoc(doc(db, 'recurring', id));
}

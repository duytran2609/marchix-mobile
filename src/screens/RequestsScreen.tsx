import { EmptyState } from '../components/EmptyState';
import { PopupAction, PopupBody } from '../components/PopupBody';
import { KeyboardSafeAreaView } from '../components/KeyboardViewport';
import { PaginatedList } from '../components/PaginatedList';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, Modal, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { TextInput } from '../components/TextInput';
import { NumberStepper } from '../components/NumberStepper';
import type { NumberStepBounds } from '../components/NumberStepper';
import type { TextInputProps } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { ClickableCardHeader } from '../components/CardChevron';
import { PageHeader } from '../components/PageHeader';
import { Button } from '../components/Button';
import { FieldLabel } from '../components/FieldLabel';
import { Metric, useMetricStyles } from '../components/Metric';
import { Dropdown } from '../components/Dropdown';
import { TimeFields } from '../components/TimeFields';
import { SearchableChoiceDropdown } from '../components/SearchableChoiceList';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { DeleteIconButton } from '../components/DeleteIconButton';
import { PopupHeader } from '../components/PopupHeader';
import { ToastLayer, useToast } from '../components/Toast';
import { workflowWriteError } from '../utils/workflowWriteError';
import { watchMemberDirectory } from '../features/auth/memberDirectory';
import type { DirectoryMember as Member } from '../features/auth/memberDirectory';
import { displayDate, vnd } from '../features/cash/cash';
import {
  canActOnRequest, changeRequest, createRequest, overtimeTaskLimit, overtimeTasks,
  pendingRequest, requestTypes, watchRequests,
} from '../features/requests/requests';
import type { RequestAccess, RequestAction, RequestFields, StaffRequest } from '../features/requests/requests';
import { CalendarDialog, DateCalendarButton } from '../features/tasks/CalendarDialog';
import { shiftDay, todayInVietnam } from '../features/tasks/taskDates';
import type { Task } from '../features/tasks/tasks';
import { useScreenStyles } from '../theme/screenStyles';
import { createThemedStyles, useTheme } from '../theme/theme';
import { formatVietnamDateTime } from '../utils/dateTime';

type RequestTasks = { tasks: Task[] | null; tasksError: boolean; onRetryTasks: () => void };
const requestTypeChoices = requestTypes.map(value => ({ value, label: value }));
const months = Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, '0'));
const displayMonth = (value: string) => value.split('-').reverse().join('/');
const groupDigits = (value: string) => value.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const digitsOnly = (value: string) => value.replace(/\D/g, '');
const rangeDays = (from: string, to: string) =>
  1 + (Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000;
const validDuration = (value: number) => value > 0 && value <= 366 && value % 0.5 === 0;
const getMemberName = (email: string | undefined, members: Member[]) =>
  members.find(member => member.email === email)?.name || email || 'Chưa chỉ định';

const displayRequestDate = (date: string, time?: string) =>
  [time, displayDate(date)].filter(Boolean).join(' ');

function overtimeClock(hours: number) {
  const totalMinutes = Math.round(hours * 60);
  return [Math.floor(totalMinutes / 60), totalMinutes % 60].map(part => String(part).padStart(2, '0')).join(':');
}

function RequestStatus({ status }: { status: string }) {
  const shared = useScreenStyles();
  const styles = useStyles();
  const tone = status === pendingRequest ? styles.pending : status === 'Đã duyệt' ? styles.approved
    : status === 'Từ chối' ? styles.rejected : undefined;
  return <Text style={[shared.badge, tone]}>{status}</Text>;
}

const requestDeleteMessage = (row: StaffRequest) =>
  `Đơn “${row.type}” tạo ngày ${displayDate(row.createdAt)} sẽ bị xóa vĩnh viễn.`;

export function RequestsScreen({ name, tasks, tasksError, onRetryTasks, initialRequestId, onBackToReview, ...access }:
  RequestAccess & RequestTasks & { name: string; initialRequestId?: string; onBackToReview?: () => void }) {
  const { email, isAdmin, canReviewRequests } = access;
  const shared = useScreenStyles();
  const styles = useStyles();
  const metricStyles = useMetricStyles();
  const { colors } = useTheme();
  const [rows, setRows] = useState<StaffRequest[] | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [directoryState, setDirectoryState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [directoryRetry, setDirectoryRetry] = useState(0);
  const [selectedId, setSelected] = useState<string | null>(initialRequestId ?? null);
  const [deleteTarget, setDeleteTarget] = useState<StaffRequest | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const deleteLock = useRef(false);
  const toast = useToast();
  useEffect(() => watchRequests({ email, isAdmin, canReviewRequests }, setRows, () => setError(true)),
    [email, isAdmin, canReviewRequests, retry]);
  const creating = selectedId === 'new';
  useEffect(() => watchMemberDirectory(isAdmin, items => {
    setMembers(items.sort((a, b) => a.name.localeCompare(b.name, 'vi')));
    setDirectoryState('ready');
  }, () => setDirectoryState('error'), creating), [isAdmin, directoryRetry, creating]);

  const memberName = (id: string) => id === email ? name : getMemberName(id, members);
  const selected = selectedId === 'new' ? 'new' : rows?.find(row => row.id === selectedId);

  const cancelDelete = () => { if (!deleteLock.current) setDeleteTarget(null); };
  async function confirmListDelete() {
    if (!deleteTarget || deleteLock.current) return;
    deleteLock.current = true;
    setDeleting(true);
    setDeleteError('');
    try {
      await changeRequest(deleteTarget, access, 'delete');
      setDeleteTarget(null);
      toast('Đã xóa đơn.');
    } catch (cause) {
      setDeleteError(cause instanceof Error && !('code' in cause) ? cause.message :
        'Không thể xóa đơn. Kiểm tra kết nối, quyền xử lý và thử lại.');
    } finally {
      deleteLock.current = false;
      setDeleting(false);
    }
  }

  return <>
    {!onBackToReview && <>
      <PageHeader title="Đơn từ">
        <Button label="+ Tạo đơn" onPress={() => setSelected('new')} />
      </PageHeader>
      <View style={shared.panel}>
        {error ? <>
          <Text accessibilityRole="alert" style={shared.error}>Không tải được danh sách đơn.</Text>
          <Button label="Tải lại" secondary onPress={() => { setError(false); setRetry(value => value + 1); }} />
        </> : rows === null ? <ActivityIndicator accessibilityLabel="Đang tải đơn từ" color={colors.accent} />
          : <>
          <View style={metricStyles.grid}>
            <Metric label="Đơn chờ duyệt" value={rows.filter(row => row.status === pendingRequest).length} />
            <Metric label="Đơn đã duyệt" value={rows.filter(row => row.status === 'Đã duyệt').length} />
          </View>
          <Text style={shared.muted}>Đơn tạm ứng được duyệt sẽ tạo đề nghị chi trong Thu chi.</Text>
        </>}
      </View>
      {!error && rows !== null && <View style={shared.stack}>
        {!rows.length && <EmptyState icon="approval" message="Chưa có đơn nào." />}
        <PaginatedList items={rows}>
        {pageItems => pageItems.map(row => {
          const canDelete = canActOnRequest(row, 'delete', access);
          return <View key={row.id} style={shared.panel}>
            <Pressable testID={`request-${row.id}`} accessibilityRole="button"
              onPress={() => setSelected(row.id)} style={({ pressed }) => [styles.requestCard, canDelete && styles.deletable, pressed && shared.dimmed]}>
              <ClickableCardHeader trailing={<RequestStatus status={row.status} />}>
                <Text style={shared.cardTitle}>{row.type}</Text>
              </ClickableCardHeader>
              <Text style={[shared.muted, canDelete && styles.dateWithDelete]}><Text style={shared.metadataLabel}>Ngày tạo: </Text>{formatVietnamDateTime(row.createdAt) || '—'}</Text>
            </Pressable>
            {canDelete && <View style={styles.deleteRequest}>
              <DeleteIconButton label={`Xóa đơn ${row.type} ngày ${displayDate(row.createdAt)}`}
                onPress={() => { setDeleteError(''); setDeleteTarget(row); }} />
            </View>}
          </View>;
        })}
        </PaginatedList>
      </View>}
      {deleteTarget && <Modal visible transparent animationType="fade" onRequestClose={cancelDelete}>
        <ConfirmDialog label="Xác nhận xóa đơn" title="Xóa đơn?" message={requestDeleteMessage(deleteTarget)}
          action="Xác nhận xóa" pendingAction="Đang xóa…" pending={deleting} error={deleteError}
          onCancel={cancelDelete} onConfirm={() => void confirmListDelete()} />
      </Modal>}
    </>}
    {onBackToReview && !selected && <Modal visible transparent animationType="fade" onRequestClose={onBackToReview}>
      <SafeAreaView style={styles.modal}>
        <View role="dialog" accessibilityLabel="Chi tiết đơn" accessibilityViewIsModal style={[styles.popup, styles.popupContent]}>
          <PopupHeader title="Chi tiết đơn" closeLabel="Đóng đơn" onClose={onBackToReview} inset={false} />
          <PopupBody inset={false} footer={error && <PopupAction label="Tải lại" secondary
            onPress={() => { setError(false); setRetry(value => value + 1); }} />}>
            {error ? <Text accessibilityRole="alert" style={shared.error}>Không tải được đơn.</Text>
              : rows === null ? <ActivityIndicator accessibilityLabel="Đang tải đơn" color={colors.accent} />
                : <EmptyState icon="approval" message="Không tìm thấy đơn hoặc bạn không còn quyền xem." />}
          </PopupBody>
        </View>
      </SafeAreaView>
    </Modal>}
    {selected && <RequestDialog row={selected === 'new' ? null : selected} access={access}
      tasks={tasks} tasksError={tasksError} onRetryTasks={onRetryTasks}
      members={members} memberName={memberName} directoryState={directoryState}
      retryDirectory={() => { setDirectoryState('loading'); setDirectoryRetry(value => value + 1); }}
      onClose={onBackToReview ?? (() => setSelected(null))} />}
  </>;
}

function RequestDialog({ row, access, members, memberName, directoryState, retryDirectory, onClose,
  tasks, tasksError, onRetryTasks }: RequestTasks & {
  row: StaffRequest | null; access: RequestAccess; members: Member[]; memberName: (email: string) => string;
  directoryState: 'loading' | 'ready' | 'error'; retryDirectory: () => void; onClose: () => void;
}) {
  const shared = useScreenStyles();
  const styles = useStyles();
  const { colors } = useTheme();
  const toast = useToast();
  const today = todayInVietnam();
  const [type, setType] = useState(row?.type || requestTypes[0]);
  const [from, setFrom] = useState(row?.from || today);
  const [to, setTo] = useState(row?.to || row?.from || today);
  const requestTime = row?.type === 'Công tác' ? row.trip?.time : row?.leaveTime;
  const [fromTime, setFromTime] = useState(requestTime?.from ?? '');
  const [toTime, setToTime] = useState(requestTime?.to ?? '');
  const [days, setDays] = useState(() => {
    if (row?.type === 'Đề xuất khác') return String(row.days ?? 1).replace('.', ',');
    const span = rangeDays(row?.from || today, row?.to || row?.from || today);
    return String(row?.days && Math.ceil(row.days) === span ? row.days : Math.max(1, span || 1)).replace('.', ',');
  });
  const [amount, setAmount] = useState(row?.amount ? String(row.amount) : '');
  const [month, setMonth] = useState(row?.month || today.slice(0, 7));
  const [monthPickerYear, setMonthPickerYear] = useState<number | null>(null);
  const [destination, setDestination] = useState(row?.trip?.destination ?? '');
  const [host, setHost] = useState(row?.trip?.host ?? '');
  const [cost, setCost] = useState(row?.trip?.estimatedCost ? String(row.trip.estimatedCost) : '');
  const savedHours = row?.overtime?.hours;
  const savedOvertimeClock = savedHours === undefined ? '' : overtimeClock(savedHours);
  const [overtimeTime, setOvertimeTime] = useState(savedOvertimeClock);
  const [selectedTasks, setSelectedTasks] = useState(() => overtimeTasks(row?.overtime));
  const [reason, setReason] = useState(row?.reason || '');
  const [approver, setApprover] = useState(row?.approverEmail || '');
  const [reply, setReply] = useState('');
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const editable = !row || canActOnRequest(row, 'edit', access);
  const canRoute = !!row && canActOnRequest(row, 'route', access);
  const canDecide = !!row && canActOnRequest(row, 'approve', access);
  const advance = type === 'Tạm ứng lương';
  const trip = type === 'Công tác';
  const overtime = type === 'Làm thêm giờ';
  const leave = type === 'Nghỉ phép';
  const range = leave || trip;
  const eligibleTasks = (tasks ?? []).filter(item => item.assigneeEmail === access.email);
  const taskChoices = [
    ...eligibleTasks,
    ...selectedTasks.filter(item => !eligibleTasks.some(eligible => eligible.id === item.id)),
  ];
  const approvers = members.filter(member => member.canReview && member.email !== (row?.createdBy || access.email));

  function fields(): RequestFields {
    if (!reason.trim()) throw new Error(overtime ? 'Nhập lý do làm thêm giờ.' : 'Nhập lý do / nội dung đơn.');
    const duration = Number(days.replace(',', '.'));
    const money = Number(amount);
    if (!advance && !overtime && ((!validDuration(duration) && !(type === 'Đề xuất khác' && duration === 0)) ||
        (range && Math.ceil(duration) !== rangeDays(from, to)))) {
      throw new Error(trip ? 'Chọn khoảng ngày công tác từ 1 đến 366 ngày.' : 'Nhập số ngày hợp lệ theo bước 0,5 ngày.');
    }
    if (advance && (!Number.isSafeInteger(money) || money <= 0)) throw new Error('Nhập số tiền tạm ứng lớn hơn 0.');
    if (advance && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('Nhập tháng lương theo dạng YYYY-MM.');
    const result: RequestFields = { type, reason: reason.trim(), from, to: overtime ? from : to,
      days: advance || overtime ? 0 : duration, amount: advance ? money : 0, month };
    const time = range && (fromTime || toTime) ? { from: fromTime, to: toTime } : undefined;
    if (time) {
      if (!fromTime || !toTime) throw new Error(`Chọn cả giờ bắt đầu và giờ kết thúc ${type.toLowerCase()}.`);
      if (from === to && fromTime >= toTime) throw new Error('Giờ kết thúc phải sau giờ bắt đầu.');
      if (leave) result.leaveTime = time;
    }
    if (trip) {
      if (!destination.trim()) throw new Error('Nhập địa điểm công tác.');
      const estimatedCost = Number(cost);
      if (!Number.isSafeInteger(estimatedCost) || estimatedCost < 0) throw new Error('Nhập chi phí dự kiến hợp lệ (VNĐ).');
      result.trip = { destination: destination.trim(), host: host.trim(), estimatedCost, ...(time && { time }) };
    }
    if (overtime) {
      const [hours, minutes] = overtimeTime.split(':').map(Number);
      // Keep the original value when editing an older request with fractional minutes.
      const extraHours = savedHours !== undefined && overtimeTime === savedOvertimeClock
        ? savedHours : (hours * 60 + minutes) / 60;
      if (!(extraHours > 0 && extraHours <= 24)) {
        throw new Error('Nhập số giờ làm thêm lớn hơn 0 và tối đa 24 giờ.');
      }
      if (!selectedTasks.length) throw new Error('Chọn công việc phụ trách.');
      result.overtime = { hours: extraHours, tasks: selectedTasks };
    }
    return result;
  }

  function selectDate(field: 'from' | 'to', day: string) {
    const start = field === 'from' ? day : from;
    const end = overtime ? start : field === 'to' ? day : to < start ? start : to;
    setFrom(start);
    setTo(end);
    if (range) setDays(String(rangeDays(start, end)));
  }

  function changeDays(value: string) {
    if (!/^\d*(?:[.,]\d*)?$/.test(value)) return;
    setDays(value);
    const duration = Number(value.replace(',', '.'));
    if (range && validDuration(duration)) setTo(shiftDay(from, Math.ceil(duration) - 1));
  }

  async function submit(action: Exclude<RequestAction, 'delete'>) {
    if (busy) return;
    setBusy(true);
    setError('');
    let writing = false;
    try {
      if (action === 'reject' && !reply.trim()) throw new Error('Nhập lý do từ chối rồi bấm Từ chối lại.');
      if ((action === 'route' || (!row && approver)) &&
          (directoryState !== 'ready' || !approvers.some(member => member.email === approver))) {
        throw new Error('Chọn người có quyền duyệt đơn.');
      }
      const draft = !row || action === 'edit' ? fields() : undefined;
      writing = true;
      if (row) await changeRequest(row, access, action, {
        fields: draft,
        value: action === 'route' ? approver : reply.trim(), creatorName: memberName(row.createdBy),
      });
      else if (draft) await createRequest(draft, approver, access.email);
      const messages = { edit: row ? 'Đã lưu thay đổi của đơn.' : 'Đã gửi đơn. Đơn đang chờ duyệt.',
        route: 'Đã chỉ định người duyệt đơn.',
        approve: row?.type === 'Tạm ứng lương' ? 'Đã duyệt đơn tạm ứng và tạo đề nghị chi chờ duyệt.' : 'Đã duyệt đơn.',
        reject: 'Đã từ chối đơn và lưu lý do.' };
      toast(messages[action]);
      onClose();
    } catch (cause) {
      if (!writing) {
        setError(cause instanceof Error ? cause.message : 'Kiểm tra thông tin trên đơn rồi thử lại.');
      } else {
        const messages = { edit: row ? 'Chưa lưu được thay đổi của đơn.' : 'Chưa xác nhận được đơn đã gửi.',
          route: 'Chưa chỉ định được người duyệt đơn.', approve: 'Chưa duyệt được đơn.', reject: 'Chưa từ chối được đơn.' };
        toast(workflowWriteError(cause, messages[action], row ? 'đơn' : 'danh sách đơn', row
          ? 'Kiểm tra kết nối và trạng thái đơn trước khi thử lại.'
          : 'Kiểm tra kết nối và danh sách đơn trước khi gửi lại.'), 'error');
      }
    } finally {
      setBusy(false);
    }
  }

  function input(label: string, value: string, onChangeText: (value: string) => void,
    options: Pick<TextInputProps, 'keyboardType' | 'inputMode' | 'multiline' | 'maxLength' | 'placeholder'> &
      { required?: boolean; requiredFor?: string; stepBounds?: NumberStepBounds }) {
    const { required, requiredFor, stepBounds, ...inputOptions } = options;
    const Input = stepBounds ? NumberStepper : TextInput;
    return <View style={styles.field}>
      <FieldLabel style={shared.label} required={required || !!requiredFor}>
        {requiredFor ? `${label} (${requiredFor})` : label}
      </FieldLabel>
      <Input accessibilityLabel={label} style={[shared.input, inputOptions.multiline && shared.messageInput]}
        editable={!busy} value={value} onChangeText={onChangeText} {...inputOptions} {...stepBounds} />
    </View>;
  }

  function dateField(field: 'from' | 'to', label: string, value: string) {
    if (range) return <View style={styles.field}>
      <FieldLabel style={shared.label} required>{label}</FieldLabel>
      <View style={styles.dateTimeRow}>
        <DateCalendarButton label={label} value={value} min={field === 'to' ? from : undefined}
          disabled={busy} style={styles.rangeDate} onChange={day => selectDate(field, day)} />
        <TimeFields label={label} value={field === 'from' ? fromTime : toTime} compact
          disabled={busy} onChange={field === 'from' ? setFromTime : setToTime} />
      </View>
    </View>;
    return <View style={styles.dateRow}>
      <FieldLabel style={[shared.label, styles.dateLabel]} required={range || overtime}>{label}</FieldLabel>
      <DateCalendarButton label={label} value={value} min={field === 'to' ? from : undefined}
        disabled={busy} style={styles.dropdown} onChange={day => selectDate(field, day)} />
    </View>;
  }

  function detail(label: string, value: string) {
    return <Text style={[shared.body, shared.metadataValue]}><Text style={shared.metadataLabel}>{label}: </Text>{value}</Text>;
  }

  return <Modal visible transparent animationType="fade" onRequestClose={() => { if (!busy) onClose(); }}>
    <KeyboardSafeAreaView style={styles.modal}>
      <View role="dialog" accessibilityLabel={row ? 'Chi tiết đơn' : 'Tạo đơn'} accessibilityViewIsModal
        style={[styles.popup, { width: Math.min(560, width - insets.left - insets.right - 32) }]}>
        <PopupHeader title={row ? 'Chi tiết đơn' : 'Tạo đơn'} closeLabel="Đóng đơn" onClose={onClose} disabled={busy} />
        <PopupBody showsVerticalScrollIndicator={false} footer={(canRoute || canDecide || editable) && <>
          {canRoute && <PopupAction label="Lưu người duyệt" secondary disabled={busy || !approver || approver === row?.approverEmail}
            onPress={() => void submit('route')} />}
          {canDecide && <View style={[shared.choices, styles.decisionActions]}>
            <PopupAction label="Duyệt" disabled={busy} onPress={() => void submit('approve')} />
            <PopupAction label="Từ chối" secondary disabled={busy} onPress={() => void submit('reject')} />
          </View>}
          {editable && <PopupAction label={row ? 'Lưu đơn' : 'Gửi đơn'} disabled={busy} onPress={() => void submit('edit')} />}
        </>}>
          <View style={styles.popupContent}>
            {row && <>
              <RequestStatus status={row.status} />
              {!!row.decidedBy && detail('Người xử lý', [memberName(row.decidedBy), formatVietnamDateTime(row.decidedAt)].filter(Boolean).join(' · '))}
            </>}
            {editable ? <>
              <View style={styles.dateRow}>
                <FieldLabel style={[shared.label, styles.dateLabel]} required>Loại đơn</FieldLabel>
                <Dropdown label="Loại đơn" hideLabel highlightSelection={false} style={styles.dropdown} value={type} choices={requestTypeChoices}
                  disabled={busy} onChange={item => {
                    if (item !== type && (item === 'Nghỉ phép' || item === 'Công tác')) setDays(String(rangeDays(from, to)));
                    setType(item);
                  }} />
              </View>
              {advance ? <>
                {input('Số tiền tạm ứng (VNĐ)', groupDigits(amount), value => setAmount(digitsOnly(value)),
                  { keyboardType: 'number-pad', required: true })}
                <FieldLabel style={shared.label} required>Trừ vào lương tháng</FieldLabel>
                <Pressable accessibilityRole="button" accessibilityLabel={`Đổi tháng năm, ${displayMonth(month)}`}
                  aria-expanded={monthPickerYear !== null} disabled={busy} style={[shared.input, styles.picker]}
                  onPress={() => {
                    if (Keyboard.isVisible()) Keyboard.dismiss();
                    setMonthPickerYear(Number(month.slice(0, 4)));
                  }}>
                  <Text style={[shared.label, shared.metadataValue]}>{displayMonth(month)}</Text>
                  <Text aria-hidden style={styles.pickerIcon}>▦</Text>
                </Pressable>
              </> : <>
                {dateField('from', overtime ? 'Ngày' : 'Từ ngày', from)}
                {overtime ? <>
                  <View style={styles.field}>
                    <FieldLabel style={shared.label} required>Số giờ làm thêm</FieldLabel>
                    <TimeFields label="Số giờ làm thêm" value={overtimeTime} duration disabled={busy} onChange={setOvertimeTime} />
                  </View>
                  <FieldLabel style={shared.label} required>Công việc phụ trách · Đã chọn {selectedTasks.length}</FieldLabel>
                  {tasksError ? <Button label="Tải lại công việc" secondary disabled={busy} onPress={onRetryTasks} />
                    : tasks === null && <ActivityIndicator accessibilityLabel="Đang tải công việc" color={colors.accent} />}
                  {(tasks !== null || taskChoices.length > 0) && <SearchableChoiceDropdown
                    title="Công việc phụ trách" placeholder="Chọn công việc" multiple showAvatar={false} emptyIcon="tasks"
                    label="Tìm công việc phụ trách" items={taskChoices.map(item => ({ id: item.id, name: item.title }))}
                    selected={selectedTasks.map(item => item.id)} disabled={busy} emptyMessage="Không có công việc phù hợp."
                    onToggle={id => {
                      if (selectedTasks.some(item => item.id === id)) {
                        setSelectedTasks(current => current.filter(item => item.id !== id));
                        return;
                      }
                      if (selectedTasks.length >= overtimeTaskLimit) {
                        setError(`Chọn tối đa ${overtimeTaskLimit} công việc cho một đơn.`);
                        return;
                      }
                      const item = eligibleTasks.find(task => task.id === id);
                      if (item) setSelectedTasks(current => [...current, { id: item.id, title: item.title }]);
                    }} />}
                </> : <>
                  {dateField('to', 'Đến ngày', to)}
                  {!trip && !leave && input('Số ngày', days, changeDays, { inputMode: 'decimal', required: type !== 'Đề xuất khác',
                    stepBounds: { min: type === 'Đề xuất khác' ? 0 : 0.5, max: 366 } })}
                </>}
                {trip && <>
                  {input('Địa điểm công tác', destination, setDestination, { maxLength: 250, required: true })}
                  {input('Đơn vị làm việc', host, setHost, { maxLength: 250 })}
                  {input('Chi phí dự kiến (VNĐ)', groupDigits(cost), value => setCost(digitsOnly(value)),
                    { keyboardType: 'number-pad' })}
                </>}
              </>}
              {input(overtime ? 'Lý do làm thêm giờ' : trip ? 'Mục đích / nội dung công tác' : 'Lý do / nội dung',
                reason, setReason, { multiline: true, maxLength: 2000, required: true })}
            </> : row && <>
              {detail('Loại đơn', row.type)}
              {advance ? <>
                {detail('Số tiền tạm ứng', vnd.format(row.amount || 0))}
                {!!row.month && detail('Trừ vào lương tháng', displayMonth(row.month))}
              </> : <>
                {detail(overtime ? 'Ngày' : 'Từ ngày', displayRequestDate(row.from, requestTime?.from))}
                {!overtime && !!row.to && detail('Đến ngày', displayRequestDate(row.to, requestTime?.to))}
                {!overtime && typeof row.days === 'number' && detail('Số ngày', row.days.toLocaleString('vi-VN'))}
                {overtime && row.overtime && detail('Số giờ làm thêm', row.overtime.hours.toLocaleString('vi-VN'))}
              </>}
              {trip && row.trip && <>
                {detail('Địa điểm công tác', row.trip.destination)}
                {!!row.trip.host && detail('Đơn vị làm việc', row.trip.host)}
                {row.trip.estimatedCost > 0 && detail('Chi phí dự kiến', vnd.format(row.trip.estimatedCost))}
              </>}
              {overtime && row.overtime && detail('Công việc phụ trách', overtimeTasks(row.overtime).map(item => item.title).join(', '))}
              {detail(overtime ? 'Lý do làm thêm giờ' : trip ? 'Mục đích / nội dung công tác' : 'Lý do / nội dung', row.reason)}
            </>}
            <View style={shared.detailRow}>
              {!row || canRoute ? <>
                <FieldLabel style={shared.label} required={canRoute}>Người duyệt</FieldLabel>
                {!!approver && directoryState === 'ready' && !approvers.some(member => member.email === approver) && <>
                  <Text style={shared.muted}>{row ? `${getMemberName(approver, members)} · ` : ''}Người đã chọn không còn trong danh sách có quyền duyệt.</Text>
                  {!row && <Button label="Bỏ chọn người duyệt" secondary disabled={busy} onPress={() => setApprover('')} />}
                </>}
                {directoryState === 'loading' && <ActivityIndicator accessibilityLabel="Đang tải người duyệt" color={colors.accent} />}
                {directoryState === 'error' && <Button label="Tải lại danh sách người duyệt" secondary disabled={busy} onPress={retryDirectory} />}
                {directoryState === 'ready' && <SearchableChoiceDropdown title="Người duyệt" label="Tìm người duyệt"
                  items={approvers.map(member => ({ id: member.email, name: member.name }))}
                  selected={approver ? [approver] : []} onToggle={id => setApprover(id === approver ? '' : id)}
                  disabled={busy} emptyMessage="Không có người duyệt phù hợp." />}
              </> : detail('Người duyệt', getMemberName(approver, members))}
            </View>
            {row?.reply ? detail('Ý kiến người duyệt', row.reply) : null}
            {error && <Text accessibilityRole="alert" style={shared.error}>{error}</Text>}
            {canDecide && input('Ý kiến xử lý', reply, setReply, { maxLength: 500, multiline: true, requiredFor: 'khi từ chối' })}
            {busy && <ActivityIndicator accessibilityLabel="Đang lưu đơn" color={colors.accent} />}
          </View>
        </PopupBody>
      </View>
      {monthPickerYear !== null && <CalendarDialog title="Trừ vào lương tháng" onClose={() => setMonthPickerYear(null)}>
        <View style={shared.listHeader}>
          <Button label="Năm trước" secondary disabled={busy || monthPickerYear <= 1} onPress={() => setMonthPickerYear(monthPickerYear - 1)} />
          <Text accessibilityLiveRegion="polite" style={shared.label}>{monthPickerYear}</Text>
          <Button label="Năm sau" secondary disabled={busy || monthPickerYear >= 9999} onPress={() => setMonthPickerYear(monthPickerYear + 1)} />
        </View>
        <View style={[shared.choices, styles.monthGrid]}>
          {months.map(item => {
            const value = String(monthPickerYear).padStart(4, '0') + '-' + item;
            return <Pressable key={item} accessibilityRole="button" accessibilityLabel={`Tháng ${Number(item)}`}
              accessibilityState={{ selected: value === month }} style={[shared.choice, styles.monthChoice, value === month && shared.selected]}
              disabled={busy} onPress={() => { setMonth(value); setMonthPickerYear(null); }}>
              <Text style={[shared.label, shared.metadataValue]}>{Number(item)}</Text>
            </Pressable>;
          })}
        </View>
      </CalendarDialog>}
      <ToastLayer safeAreaApplied />
    </KeyboardSafeAreaView>
  </Modal>;
}

const useStyles = createThemedStyles(colors => StyleSheet.create({
  modal: { flex: 1, backgroundColor: '#17102588', justifyContent: 'center', alignItems: 'center', padding: 16 },
  popup: { maxHeight: '92%', borderRadius: 18, overflow: 'hidden', backgroundColor: colors.paper,
    borderWidth: 1, borderColor: colors.line },
  popupContent: { gap: 14, padding: 20 },
  field: { gap: 6 },
  decisionActions: { justifyContent: 'flex-end' },
  requestCard: { gap: 4 },
  deletable: { minHeight: 58 },
  dateWithDelete: { paddingRight: 48 },
  deleteRequest: { position: 'absolute', right: 4, bottom: 6 },
  dateRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  dateTimeRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  rangeDate: { flexGrow: 1, flexBasis: 116 },
  dateLabel: { width: 76 },
  dropdown: { flex: 1 },
  picker: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  pickerIcon: { color: colors.accent, fontSize: 20 },
  monthGrid: { width: '100%', maxWidth: 240, alignSelf: 'center', justifyContent: 'center' },
  monthChoice: { width: 54, paddingHorizontal: 4, alignItems: 'center' },
  pending: { color: colors.warning, backgroundColor: colors.warningSoft },
  approved: { color: colors.success, backgroundColor: colors.successSoft },
  rejected: { color: colors.danger, backgroundColor: colors.dangerSoft },
}));

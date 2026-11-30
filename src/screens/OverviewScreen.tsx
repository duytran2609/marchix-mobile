import { EmptyState } from '../components/EmptyState';
import { PaginatedList } from '../components/PaginatedList';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import type { GestureResponderEvent } from 'react-native';
import type { ReactNode } from 'react';
import { CardChevron } from '../components/CardChevron';
import { Button } from '../components/Button';
import { OverviewGreeting } from '../components/OverviewGreeting';
import { cashStatus, cashTotals, verifiedCash, vnd, watchCash } from '../features/cash/cash';
import type { Cash, CashAccess } from '../features/cash/cash';
import { DailyChecklist } from '../features/daily-checklist/DailyChecklist';
import { projectMetrics, watchPilotProjectTasks, watchProjects } from '../features/projects/projects';
import type { Project } from '../features/projects/projects';
import { pendingRequest, watchRequests } from '../features/requests/requests';
import type { StaffRequest } from '../features/requests/requests';
import { formatDue, formatTaskDate, shiftDay } from '../features/tasks/taskDates';
import { overdueTaskLabel } from '../features/tasks/taskLabels';
import type { Task } from '../features/tasks/tasks';
import { overdueTaskBucket, taskStatusSummary } from '../features/tasks/taskStatusSummary';
import { statusTone } from '../features/tasks/TaskProgress';
import { useVietnamToday } from '../features/tasks/useVietnamToday';
import { mondayOf, suggestWeekTasks } from '../features/weekly-plan/weeklyPlan';
import type { WorkspaceRoute } from '../navigation/workspaceRoutes';
import { pilotMode } from '../services/firebase/firebase';
import { useScreenStyles } from '../theme/screenStyles';
import { createThemedStyles, useTheme } from '../theme/theme';

type Load<T> = T[] | 'error' | null;
type Entry = { label: string; detail?: string; route: WorkspaceRoute };
const decisionFilters = [
  { value: 'all', label: 'Tất cả' }, { value: 'cho-duyet', label: 'Công việc' },
  { value: 'don-tu', label: 'Đơn từ' }, { value: 'thu-chi', label: 'Thu chi' }, { value: 'du-an', label: 'Dự án' },
] as const;
type DecisionFilter = typeof decisionFilters[number]['value'];
const weekDayLabels = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const waiting = (row: Cash) => ['Chờ thu', 'Chờ chi'].includes(cashStatus(row));
const amount = (rows: Cash[]) => rows.reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
const taskRoute = (task: Task): WorkspaceRoute => ({
  screen: 'task-detail', task: { id: task.id, direct: true }, backTo: 'tong-quan',
});

const ringRadius = 60;
const ringCenterRadius = 45;

function TaskRing({ segments, selected, onSelect }: {
  segments: { status: string; count: number; color: string }[];
  selected?: string;
  onSelect: (status: string) => void;
}) {
  const styles = useStyles();
  const total = segments.reduce((sum, segment) => sum + segment.count, 0);
  const activeSegment = segments.find(segment => segment.status === selected);
  let start = 0;
  const sectors = segments.filter(segment => segment.count > 0).map(segment => {
    const sweep = 360 * segment.count / total;
    const angle = start;
    start += sweep;
    return { ...segment, angle, sweep };
  });

  function selectSector({ nativeEvent }: GestureResponderEvent) {
    // Web presses use mouse offsets. Native presses use coordinates relative to the ring.
    const { locationX, locationY, offsetX, offsetY } = nativeEvent as GestureResponderEvent['nativeEvent'] &
      { offsetX?: number; offsetY?: number };
    const x = (offsetX ?? locationX) - ringRadius;
    const y = (offsetY ?? locationY) - ringRadius;
    const distance = Math.hypot(x, y);
    if (distance < ringCenterRadius || distance > ringRadius) return;
    const angle = (Math.atan2(x, -y) * 180 / Math.PI + 360) % 360;
    const sector = sectors.find(item => angle >= item.angle && angle < item.angle + item.sweep);
    if (sector) onSelect(sector.status);
  }

  return <Pressable accessible accessibilityLabel={`${total} công việc`} focusable={false}
    style={styles.ring} onPress={selectSector}>
    <View aria-hidden pointerEvents="none" style={StyleSheet.absoluteFill}>
      {sectors.map(({ status, color, angle, sweep }) => <View key={status} testID={`task-ring-sector-${status}`}
        style={[StyleSheet.absoluteFill, selected && selected !== status && styles.dimmed]}>
        {/* Each clipped semicircle covers up to 180 degrees on native and web. */}
        {[0, 180].filter(offset => offset < sweep).map(offset =>
          <View key={offset} style={[StyleSheet.absoluteFill, { transform: [{ rotate: `${angle + offset}deg` }] }]}>
            <View style={styles.ringWindow}>
              <View style={[styles.ringSweep, { transform: [{ rotate: `${Math.min(sweep - offset, 180)}deg` }] }]}>
                <View style={[styles.ringHalf, { backgroundColor: color }]} />
              </View>
            </View>
          </View>)}
      </View>)}
    </View>
    <View style={styles.ringCenter} aria-hidden pointerEvents="none">
      <Text style={styles.total}>{activeSegment?.count ?? total}</Text>
      <Text numberOfLines={1} style={styles.ringCaption}>{activeSegment?.status ?? 'công việc'}</Text>
    </View>
  </Pressable>;
}

export function OverviewScreen({
  email, name, isAdmin, canReadCash, canReviewCash, canReviewRequests, personalTasks, tasksError, onRetryTasks, onNavigate,
}: CashAccess & {
  name: string;
  canReviewRequests: boolean;
  personalTasks: Task[] | null;
  tasksError: boolean;
  onRetryTasks: () => void;
  onNavigate: (route: WorkspaceRoute) => void;
}) {
  const styles = useStyles();
  const screen = useScreenStyles();
  const { colors, dark } = useTheme();
  const { width } = useWindowDimensions();
  const [projects, setProjects] = useState<Load<Project>>(null);
  const [cash, setCash] = useState<Load<Cash>>(null);
  const [requests, setRequests] = useState<Load<StaffRequest>>(null);
  const [overviewTasks, setOverviewTasks] = useState<Load<Task>>(null);
  const [retry, setRetry] = useState(0);
  const [group, setGroup] = useState<string | null>(null);
  const [showDecisions, setShowDecisions] = useState(false);
  const [decisionFilter, setDecisionFilter] = useState<DecisionFilter>('all');
  const [showDebt, setShowDebt] = useState(false);
  const [selectedMonth, setSelectedMonth] = useState<string | null>(null);
  const [selectedWeekDay, setSelectedWeekDay] = useState<string | null>(null);
  const useOverviewTasks = isAdmin || pilotMode;

  useEffect(() => {
    const stopProjects = watchProjects(setProjects, () => setProjects('error'));
    const stopCash = isAdmin || canReadCash || canReviewCash
      ? watchCash({ email, isAdmin, canReadCash, canReviewCash }, setCash, () => setCash('error'))
      : undefined;
    const stopRequests = isAdmin || canReviewRequests
      ? watchRequests({ email, isAdmin, canReviewRequests }, setRequests, () => setRequests('error'))
      : undefined;
    const stopTasks = useOverviewTasks
      ? watchPilotProjectTasks(email, isAdmin, setOverviewTasks, () => setOverviewTasks('error'))
      : undefined;
    return () => { stopProjects(); stopCash?.(); stopRequests?.(); stopTasks?.(); };
  }, [email, isAdmin, canReadCash, canReviewCash, canReviewRequests, useOverviewTasks, retry]);

  function reload() {
    setProjects(null);
    setCash(null);
    setRequests(null);
    setOverviewTasks(null);
    if (tasksError) onRetryTasks();
    setRetry(value => value + 1);
  }

  const tasks = tasksError ? 'error' : personalTasks;
  const projectTasks = pilotMode ? overviewTasks : tasks;
  const decisionTasks = useOverviewTasks ? overviewTasks : tasks;
  const today = useVietnamToday(true);
  const nextWeek = shiftDay(today, 7);
  const weekStart = mondayOf(today);
  const weekEnd = shiftDay(weekStart, 6);
  const myWeekTasks = Array.isArray(tasks) ? suggestWeekTasks(tasks, email, today, weekEnd) : [];
  const weekDays = weekDayLabels.map((label, index) => {
    const date = shiftDay(weekStart, index);
    return { date, label, tasks: myWeekTasks.filter(task => task.due === date) };
  }).filter(day => day.date >= today);
  const activeWeekDay = weekDays.find(day => day.date === selectedWeekDay) ??
    weekDays.find(day => day.tasks.length > 0) ?? weekDays[0];
  const maxWeekTasks = Math.max(1, ...weekDays.map(day => day.tasks.length));
  const summary = taskStatusSummary(Array.isArray(tasks) ? tasks : []);
  const overdue = overdueTaskBucket(summary, today);
  const selectedGroup = [...summary, overdue].find(bucket => bucket.status === group && bucket.tasks.length > 0);
  const selectedStatus = selectedGroup?.status;
  const taskSegments = summary.map(({ status, tasks }) => ({
    status, count: tasks.length, color: ringStatusColor(status),
  }));
  const taskLegend = [...taskSegments, {
    status: overdue.status, count: overdue.tasks.length, color: statusTone(overdue.status, colors).text,
  }];
  function ringStatusColor(status: string) {
    if (status === 'Khác') return colors.accent;
    if (status === 'Chờ duyệt') return colors.warning;
    if (dark && status === 'Đang làm') return '#90CAFF';
    return statusTone(status, colors).text;
  }
  const toggleStatus = (status: string) => setGroup(current => current === status ? null : status);
  const ledger = Array.isArray(cash) ? cash : [];
  const scheduled = ledger.filter(row => waiting(row) && verifiedCash(row));
  const upcoming = scheduled.filter(row => row.dueDate >= today && row.dueDate <= nextWeek);
  const income = amount(upcoming.filter(row => row.type === 'thu'));
  const expense = amount(upcoming.filter(row => row.type === 'chi'));
  const month = today.slice(0, 7);
  const series = Array.from({ length: 6 }, (_, index) => {
    const date = new Date(`${month}-01T00:00:00Z`);
    date.setUTCMonth(date.getUTCMonth() + index - 5);
    const key = date.toISOString().slice(0, 7);
    return { key, ...cashTotals(ledger.filter(row => row.date?.startsWith(key))) };
  });
  const maxCash = Math.max(1, ...series.flatMap(item => [item.income, item.expense]));
  const hasCashActivity = series.some(item => item.income > 0 || item.expense > 0);
  const cashMonth = series.find(item => item.key === selectedMonth) ?? series[series.length - 1];
  const pendingRequests = (Array.isArray(requests) ? requests : []).filter(row => row.status === pendingRequest);
  const lateCash = scheduled.filter(row => row.dueDate && row.dueDate < today);
  const unscheduledCash = scheduled.filter(row => !row.dueDate).length;
  const cashDueScale = Math.max(1, income, expense);
  const cashBalance = income - expense;

  const decisions: Entry[] = [];
  const activeProjects = (Array.isArray(projects) ? projects : [])
    .filter(project => !['Xong', 'Tạm dừng'].includes(project.status))
    .map(project => {
      const rows = Array.isArray(projectTasks) ? projectTasks.filter(task => task.projectId === project.id) : [];
      const metrics = projectMetrics(rows, today);
      const risk = Boolean(project.risks?.trim() || (project.deadline && project.deadline <= nextWeek) ||
        rows.some(task => task.status === 'Vướng' || (task.status !== 'Xong' && task.due && task.due < today)));
      return { project, metrics, count: rows.length, risk };
    }).sort((a, b) => Number(b.risk) - Number(a.risk) ||
      (a.project.deadline || '9999').localeCompare(b.project.deadline || '9999'));

  if (isAdmin) {
    for (const task of Array.isArray(decisionTasks) ? decisionTasks : []) {
      if (task.status === 'Chờ duyệt') decisions.push({ label: task.title, detail: 'Công việc chờ duyệt', route: { screen: 'cho-duyet' } });
    }
    for (const row of pendingRequests) decisions.push({ label: row.reason || row.type, detail: 'Đơn từ chờ duyệt', route: { screen: 'don-tu' } });
    for (const row of ledger) {
      const status = cashStatus(row);
      const reason = status === 'Chờ duyệt' ? 'Thu chi chờ duyệt'
        : waiting(row) && !verifiedCash(row) ? 'Thiếu dấu vết duyệt'
        : waiting(row) && row.dueDate && row.dueDate <= nextWeek ? 'Khoản thu chi đến hạn'
        : ['Đã thu', 'Đã chi'].includes(status) && !String(row.ref ?? '').trim() ? 'Thiếu mã tham chiếu chứng từ' : '';
      if (reason) decisions.push({ label: row.note || row.partyName || 'Khoản thu chi',
        detail: `${reason} · ${vnd.format(row.amount)}`, route: { screen: 'thu-chi' } });
    }
    for (const { project, risk } of activeProjects) {
      if (risk) decisions.push({ label: project.name, detail: project.risks || 'Dự án cần chú ý',
        route: { screen: 'du-an', projectId: project.id } });
    }
  }

  function row(entry: Entry, key: string | number) {
    return <Pressable key={key} accessibilityRole="button" onPress={() => onNavigate(entry.route)} style={styles.row}>
      <View style={styles.grow}>
        <Text style={screen.label}>{entry.label}</Text>
        {!!entry.detail && <Text style={screen.muted}>{entry.detail}</Text>}
      </View>
      <CardChevron />
    </Pressable>;
  }

  function weekTaskRow(task: Task) {
    return row({
      label: task.title,
      detail: task.status === 'Vướng' ? `Đang vướng · ${formatDue(task.due)}` : formatDue(task.due),
      route: taskRoute(task),
    }, task.id);
  }

  function card(title: string, children: ReactNode, options?: { primary?: boolean; action?: ReactNode }) {
    return <View style={[screen.panel, styles.card, width >= 760 && (options?.primary ? styles.widePrimary : styles.wide)]}>
      <View style={styles.cardHeading}>
        <Text accessibilityRole="header" style={[screen.cardTitle, styles.grow]}>{title}</Text>
        {options?.action}
      </View>
      {children}
    </View>;
  }

  function state(data: Load<unknown>, children: ReactNode) {
    if (data === 'error') return <Text style={screen.error}>Không tải được dữ liệu.</Text>;
    if (!data) return <ActivityIndicator color={colors.accent} accessibilityLabel="Đang tải dữ liệu" />;
    return children;
  }

  function bar(value: number, color: string) {
    return <View aria-hidden style={styles.track}>
      <View style={[styles.fill, { width: `${value}%`, backgroundColor: color }]} />
    </View>;
  }

  const sources = [tasks, projectTasks, projects, ...(isAdmin ? [cash, requests, decisionTasks] : canReadCash ? [cash] : [])];
  const unavailable = sources.includes('error');
  const decisionGroups = decisionFilters.map(filter => ({
    ...filter, items: filter.value === 'all' ? decisions : decisions.filter(entry => entry.route.screen === filter.value),
  }));
  const entries = decisionGroups.find(group => group.value === decisionFilter)?.items ?? [];
  const incomplete = sources.some(source => !Array.isArray(source));

  return <>
    <OverviewGreeting name={name} email={email} />
    <DailyChecklist email={email} isAdmin={isAdmin} canReadCash={canReadCash} canReviewCash={canReviewCash}
      canReviewRequests={canReviewRequests} cash={cash} requests={requests} onNavigate={onNavigate} onRetry={reload} />
    {unavailable && <Button secondary label="Tải lại dữ liệu" onPress={reload} />}
    {isAdmin && <View style={screen.panel}>
      <Pressable accessibilityRole="button"
        accessibilityLabel={incomplete ? 'Cần quyết định' : `Cần quyết định (${decisions.length})`}
        accessibilityState={{ expanded: showDecisions }} aria-expanded={showDecisions} style={styles.decisionSummary}
        onPress={() => {
          setDecisionFilter('all');
          setShowDecisions(value => !value);
        }}>
        <View aria-hidden style={styles.decisionBadge}>
          <Text style={styles.decisionValue}>{incomplete ? '–' : decisions.length}</Text>
        </View>
        <Text style={[screen.cardTitle, styles.grow]}>Cần quyết định</Text>
        <View style={showDecisions ? styles.chevronUp : styles.chevronDown}><CardChevron /></View>
      </Pressable>
      <View style={styles.metrics}>
        {decisionGroups.slice(1).map(({ value, label, items }) => {
          const selected = showDecisions && decisionFilter === value;
          return <Pressable key={value} accessibilityRole="button" aria-pressed={selected}
            accessibilityLabel={incomplete ? label : `${label}, ${items.length} mục cần quyết định`}
            accessibilityState={{ selected }} style={[styles.metricTile, selected && styles.tileSelected]}
            onPress={() => {
              setDecisionFilter(value);
              setShowDecisions(!selected);
            }}>
            <Text style={[styles.metricNumber, items.length > 0 && !incomplete && styles.attention]}>
              {incomplete ? '–' : items.length}
            </Text>
            <Text style={screen.muted}>{label}</Text>
          </Pressable>;
        })}
      </View>
      {showDecisions && <>
        <Text accessibilityRole="header" style={screen.cardTitle}>Việc cần quyết định</Text>
        {incomplete && <Text style={screen.muted}>{unavailable ? 'Một phần dữ liệu chưa tải được.' : 'Đang tải thêm dữ liệu…'}</Text>}
        <PaginatedList items={entries} resetKey={decisionFilter}>{pageItems => pageItems.map(row)}</PaginatedList>
        {!entries.length && !incomplete && <EmptyState icon="approval" message="Không có mục cần xử lý." />}
      </>}
    </View>}
    <View style={styles.grid}>
      {canReadCash && card('Dòng tiền thực tế', state(cash, <>
        <View style={styles.chartLegend}>
          <Text style={[screen.muted, styles.grow]}>6 tháng gần nhất</Text>
          <View style={styles.legendItem}>
            <View aria-hidden style={[styles.dot, { backgroundColor: colors.success }]} />
            <Text style={screen.muted}>Đã thu</Text>
          </View>
          <View style={styles.legendItem}>
            <View aria-hidden style={[styles.dot, { backgroundColor: colors.accent }]} />
            <Text style={screen.muted}>Đã chi</Text>
          </View>
        </View>
        {hasCashActivity && <View style={styles.chart} aria-hidden>
          {series.map(item => <View key={item.key} style={[styles.chartMonth,
            hasCashActivity && item.key === cashMonth.key && styles.monthSelected]}>
            <View style={[styles.column, { height: `${100 * item.income / maxCash}%`, backgroundColor: colors.success }]} />
            <View style={[styles.column, { height: `${100 * item.expense / maxCash}%`, backgroundColor: colors.accent }]} />
          </View>)}
        </View>}
        <View style={styles.months}>
          {series.map(item => <Pressable key={item.key} accessibilityRole="button"
            accessibilityLabel={`Tháng ${Number(item.key.slice(5))}/${item.key.slice(0, 4)}`}
            accessibilityState={{ selected: item.key === cashMonth.key }}
            aria-pressed={item.key === cashMonth.key}
            style={[styles.monthButton, item.key === cashMonth.key && styles.monthButtonSelected,
              hasCashActivity && item.key === cashMonth.key && styles.monthSelected]}
            onPress={() => setSelectedMonth(item.key)}>
            <Text style={item.key === cashMonth.key ? styles.link : screen.muted}>T{Number(item.key.slice(5))}</Text>
          </Pressable>)}
        </View>
        {cashMonth.income || cashMonth.expense ? <View style={styles.metrics} accessibilityLiveRegion="polite">
          {[
            { label: 'Đã thu', value: cashMonth.income, color: colors.success },
            { label: 'Đã chi', value: cashMonth.expense, color: colors.accent },
          ].map(({ label, value, color }) => <View key={label} style={[styles.metricTile, styles.cashTile, { borderLeftColor: color }]}>
            <Text>
              <Text style={[screen.label, screen.metadataLabel]}>{label}{'\n'}</Text>
              <Text style={styles.cashValue}>{vnd.format(value)}</Text>
            </Text>
          </View>)}
        </View> : <EmptyState icon="wallet" message="Chưa ghi nhận khoản đã thu hoặc đã chi trong kỳ." announce />}
        <Pressable accessibilityRole="button" style={styles.sectionAction} onPress={() => onNavigate({ screen: 'thu-chi' })}>
          <Text style={styles.sectionActionLabel}>Mở sổ Thu chi</Text>
        </Pressable>
      </>), { primary: true })}
      {card('Tình trạng công việc', state(tasks, <>
        <Text style={screen.muted}>Công việc tôi nhận hoặc giao, gồm cả việc đã xong.</Text>
        <View style={styles.taskSummary}>
          <TaskRing segments={taskSegments} selected={selectedStatus === overdueTaskLabel ? undefined : selectedStatus}
            onSelect={toggleStatus} />
          <View style={styles.taskLegend}>
            {taskLegend.map(({ status, count, color }) => <Pressable key={status} accessibilityRole="button"
              aria-expanded={selectedStatus === status} disabled={!count}
              onPress={() => toggleStatus(status)}
              style={[styles.legendRow, selectedStatus && selectedStatus !== status && styles.dimmed]}>
              <View aria-hidden style={[styles.dot, { backgroundColor: color }]} />
              <Text style={[screen.label, screen.metadataLabel, styles.grow]}>{status}</Text>
              <Text style={[screen.label, screen.metadataValue]}>{count}</Text>
            </Pressable>)}
          </View>
        </View>
        {selectedGroup && <View style={screen.stack}>
          <Text accessibilityRole="header" style={screen.cardTitle}>{selectedGroup.status}</Text>
          {[...selectedGroup.tasks].sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'))
            .slice(0, 8).map(task => row({ label: task.title, detail: formatDue(task.due), route: taskRoute(task) }, task.id))}
          <Button secondary label="Mở Công việc" onPress={() => onNavigate({ screen: 'cong-viec' })} />
        </View>}
      </>))}
      {card('Tiến độ dự án', state(projects, <>
        {!activeProjects.length && <EmptyState icon="project" message="Chưa có dự án đang theo dõi." />}
        {activeProjects.slice(0, 4).map(({ project, metrics, count, risk }) => {
          const { progress, done, overdue, blocked } = metrics;
          return <Pressable key={project.id} accessibilityRole="button" style={styles.projectTile}
            onPress={() => onNavigate({ screen: 'du-an', projectId: project.id })}>
            <View style={styles.cardHeading}>
              <Text style={[screen.label, styles.grow]}>{project.name}</Text>
              {progress !== null && <Text style={styles.projectPercent}>{progress}%</Text>}
              <CardChevron />
            </View>
            {progress !== null
              ? bar(progress, progress === 100 ? colors.success : colors.accent)
              : <Text style={screen.muted}>{projectTasks === 'error' ? 'Không tải được' :
                !projectTasks ? 'Đang tải…' : 'Chưa có việc trong phạm vi xem'}</Text>}
            <View style={styles.projectChips}>
              {progress !== null && <Text style={[styles.chip, styles.successChip]}>{done}/{count} việc xong</Text>}
              {overdue > 0 && <Text style={[styles.chip, styles.dangerChip]}>{overdue} quá hạn</Text>}
              {blocked > 0 && <Text style={[styles.chip, styles.warningChip]}>{blocked} đang vướng</Text>}
              {risk && overdue === 0 && blocked === 0 && <Text style={[styles.chip, styles.warningChip]}>Cần chú ý</Text>}
            </View>
          </Pressable>;
        })}
      </>), { primary: true, action: <Pressable accessibilityRole="button" style={styles.inlineAction}
        onPress={() => onNavigate({ screen: 'du-an' })}><Text style={styles.link}>Tất cả dự án</Text></Pressable> })}
      {isAdmin && card('Thu chi đến hạn', state(cash, <>
        <Text style={screen.muted}>7 ngày tới · Khoản đã duyệt</Text>
        <View style={styles.cashComparison}>
          {[
            { label: 'Phải thu', value: income, color: colors.success },
            { label: 'Phải chi', value: expense, color: colors.accent },
          ].map(({ label, value, color }) => <View key={label} style={styles.cashLine}>
            <View style={[styles.cardHeading, styles.cashHeading]}>
              <Text style={[screen.label, styles.grow]}>{label}</Text>
              <Text style={[styles.cashValue, { color }]}>{vnd.format(value)}</Text>
            </View>
            {bar(100 * value / cashDueScale, color)}
          </View>)}
        </View>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: showDebt }}
          style={styles.sectionAction} onPress={() => setShowDebt(value => !value)}>
          <Text style={styles.sectionActionLabel}>Chi tiết công nợ</Text>
        </Pressable>
        {showDebt && <>
          <View style={[styles.metricTile, styles.balanceTile]}>
            <Text style={[styles.cashValue, cashBalance < 0 && styles.attention]}>{vnd.format(cashBalance)}</Text>
            <Text style={screen.muted}>Chênh lệch 7 ngày</Text>
          </View>
          <View style={styles.metrics}>
            <View style={styles.metricTile}>
              <Text style={[styles.metricNumber, lateCash.length > 0 && styles.attention]}>{lateCash.length}</Text>
              <Text style={screen.muted}>Khoản quá hạn</Text>
            </View>
            <View style={styles.metricTile}>
              <Text style={styles.metricNumber}>{unscheduledCash}</Text>
              <Text style={screen.muted}>Khoản chưa có hạn</Text>
            </View>
          </View>
          <Button secondary label="Mở Thu chi" onPress={() => onNavigate({ screen: 'thu-chi' })} />
        </>}
      </>))}
      {card('Việc của tôi tuần này', state(tasks, <>
        <ScrollView horizontal contentContainerStyle={styles.weekChart}>
          {weekDays.map(({ date, label, tasks }) => {
            const selected = date === activeWeekDay.date;
            return <Pressable key={date} accessibilityRole="button" aria-pressed={selected}
              accessibilityState={{ selected }}
              accessibilityLabel={`${date === today ? 'Hôm nay, ' : ''}${formatTaskDate(date)}, ${tasks.length} việc đến hạn`}
              style={[styles.weekDay, selected && styles.tileSelected]} onPress={() => setSelectedWeekDay(date)}>
              <Text style={styles.weekCount}>{tasks.length}</Text>
              <View aria-hidden style={styles.weekTrack}>
                <View style={[styles.weekColumn, { height: `${100 * tasks.length / maxWeekTasks}%` }]} />
              </View>
              <Text style={[styles.weekLabel, date === today && styles.weekToday]}>{label}</Text>
              <Text style={styles.weekDate}>{formatTaskDate(date).slice(0, 5)}</Text>
            </Pressable>;
          })}
        </ScrollView>
        <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={screen.label}>
          {activeWeekDay.date === today ? 'Hôm nay' : formatTaskDate(activeWeekDay.date).slice(0, 5)} · {activeWeekDay.tasks.length} việc đến hạn
        </Text>
        {activeWeekDay.tasks.length === 0
          ? <EmptyState icon="calendar" message={myWeekTasks.length ? 'Không có việc đến hạn ngày này.' : 'Không có việc đến hạn từ hôm nay đến hết tuần.'} />
          : activeWeekDay.tasks.length > 5
            ? <PaginatedList items={activeWeekDay.tasks} resetKey={activeWeekDay.date}>{pageItems => pageItems.map(weekTaskRow)}</PaginatedList>
            : activeWeekDay.tasks.map(weekTaskRow)}
        <Pressable accessibilityRole="button" style={styles.sectionAction}
          onPress={() => onNavigate({ screen: 'ke-hoach-tuan' })}>
          <Text style={styles.sectionActionLabel}>Mở kế hoạch tuần</Text>
        </Pressable>
      </>), { primary: true })}
    </View>
  </>;
}

const useStyles = createThemedStyles(colors => StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'stretch', gap: 14 },
  card: { width: '100%', gap: 10, padding: 16 },
  widePrimary: { flexBasis: '54%', flexGrow: 1 },
  wide: { flexBasis: '42%', flexGrow: 1 },
  cardHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  inlineAction: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  sectionAction: { alignSelf: 'stretch', minHeight: 48, paddingHorizontal: 16, paddingVertical: 10,
    alignItems: 'center', justifyContent: 'center', borderRadius: 9, borderWidth: 1, borderColor: colors.accent,
    backgroundColor: colors.accentSoft },
  sectionActionLabel: { color: colors.accent, fontSize: 15, fontWeight: '700', textAlign: 'center' },
  grow: { flex: 1, minWidth: 0 },
  decisionSummary: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  decisionBadge: { minWidth: 48, minHeight: 48, paddingHorizontal: 8, borderRadius: 12, backgroundColor: colors.accentSoft,
    alignItems: 'center', justifyContent: 'center' },
  decisionValue: { color: colors.accent, fontSize: 26, fontWeight: '800', fontVariant: ['tabular-nums'] },
  chevronUp: { transform: [{ rotate: '-90deg' }] },
  chevronDown: { transform: [{ rotate: '90deg' }] },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  metricTile: { flexGrow: 1, flexBasis: '44%', minHeight: 62, gap: 2, padding: 10, borderRadius: 12,
    backgroundColor: colors.background, borderWidth: 1, borderColor: colors.line },
  tileSelected: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
  metricNumber: { fontSize: 21, fontWeight: '800', color: colors.ink, fontVariant: ['tabular-nums'] },
  attention: { color: colors.danger },
  projectTile: { gap: 8, padding: 12, borderWidth: 1, borderColor: colors.line, borderRadius: 12, backgroundColor: colors.background },
  projectPercent: { color: colors.accent, fontSize: 21, fontWeight: '800', fontVariant: ['tabular-nums'] },
  projectChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { fontSize: 12, fontWeight: '700', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, overflow: 'hidden' },
  successChip: { color: colors.success, backgroundColor: colors.successSoft },
  dangerChip: { color: colors.danger, backgroundColor: colors.dangerSoft },
  warningChip: { color: colors.warning, backgroundColor: colors.warningSoft },
  cashComparison: { gap: 12, padding: 12, borderRadius: 12, backgroundColor: colors.background, borderWidth: 1, borderColor: colors.line },
  cashLine: { gap: 6 },
  balanceTile: { flexGrow: 0, flexBasis: 'auto' },
  cashTile: { borderLeftWidth: 4 },
  cashHeading: { flexWrap: 'wrap' },
  cashValue: { color: colors.ink, fontSize: 20, fontWeight: '800', fontVariant: ['tabular-nums'] },
  weekChart: { flexGrow: 1, minWidth: '100%', gap: 3, paddingBottom: 4 },
  weekDay: { flex: 1, minWidth: 44, alignItems: 'center', gap: 3, paddingHorizontal: 2, paddingVertical: 6,
    backgroundColor: colors.background, borderWidth: 1, borderColor: colors.line, borderRadius: 9 },
  weekCount: { color: colors.ink, fontSize: 16, fontWeight: '800', fontVariant: ['tabular-nums'] },
  weekTrack: { width: '70%', maxWidth: 26, height: 52, justifyContent: 'flex-end', backgroundColor: colors.surfaceMuted,
    borderRadius: 4, overflow: 'hidden' },
  weekColumn: { width: '100%', backgroundColor: colors.accent, borderRadius: 4 },
  weekLabel: { color: colors.ink, fontSize: 12, fontWeight: '700' },
  weekToday: { color: colors.accent },
  weekDate: { color: colors.muted, fontSize: 11 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, paddingVertical: 8,
    borderTopWidth: 1, borderTopColor: colors.line },
  chart: { height: 140, flexDirection: 'row', gap: 4, borderBottomWidth: 1, borderBottomColor: colors.line },
  chartLegend: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  chartMonth: { flex: 1, flexDirection: 'row', justifyContent: 'center', alignItems: 'flex-end', gap: 3, borderRadius: 6 },
  column: { width: '30%', maxWidth: 22, borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  months: { flexDirection: 'row', gap: 4 },
  monthButton: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center',
    borderRadius: 6, borderWidth: 1, borderColor: colors.line },
  monthSelected: { backgroundColor: colors.accentSoft },
  monthButtonSelected: { borderColor: colors.accent },
  taskSummary: { alignItems: 'center', gap: 14 },
  taskLegend: { alignSelf: 'stretch' },
  legendRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
  dimmed: { opacity: 0.38 },
  ring: { width: ringRadius * 2, height: ringRadius * 2, borderRadius: ringRadius, overflow: 'hidden', backgroundColor: colors.line,
    alignItems: 'center', justifyContent: 'center' },
  ringWindow: { position: 'absolute', left: ringRadius, top: 0, width: ringRadius, height: ringRadius * 2, overflow: 'hidden' },
  ringSweep: { position: 'absolute', left: -ringRadius, top: 0, width: ringRadius * 2, height: ringRadius * 2 },
  ringHalf: { width: ringRadius, height: ringRadius * 2 },
  ringCenter: { width: ringCenterRadius * 2, height: ringCenterRadius * 2, borderRadius: ringCenterRadius, backgroundColor: colors.paper,
    alignItems: 'center', justifyContent: 'center' },
  ringCaption: { color: colors.muted, fontSize: 11, width: '100%', textAlign: 'center' },
  track: { height: 7, backgroundColor: colors.surfaceMuted, borderRadius: 8, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 8 },
  dot: { width: 9, height: 9, borderRadius: 5 },
  total: { color: colors.ink, fontSize: 28, fontWeight: '800' },
  link: { color: colors.accent, fontWeight: '700' },
}));

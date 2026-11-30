import { Modal, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { KeyboardViewport } from '../../components/KeyboardViewport';
import { PopupBody } from '../../components/PopupBody';
import { PopupHeader } from '../../components/PopupHeader';
import { useScreenStyles } from '../../theme/screenStyles';
import { createThemedStyles } from '../../theme/theme';

const guideSections = [
  {
    title: 'Bắt đầu',
    items: [
      'Đăng nhập bằng tài khoản Google đã được quản trị viên cấp quyền.',
      'Nhấn biểu tượng menu ở góc trên bên trái để mở danh sách chức năng. Gõ vào ô tìm kiếm để tìm nhanh một mục.',
      'Nhấn giữ một mục trong menu để ghim hoặc bỏ ghim mục đó khỏi thanh điều hướng dưới (cần bật “Ghim mục yêu thích”).',
      'Biểu tượng chuông ở góc trên bên phải hiển thị thông báo mới, nhắc hạn công việc và các mục chờ xử lý.',
    ],
  },
  {
    title: 'Tổng quan',
    items: [
      'Xem lời chào, công việc hàng ngày và các mục cần chú ý trong ngày.',
      'Theo dõi tình trạng công việc, tiến độ dự án, dòng tiền và việc đến hạn trong tuần. Nhấn vào từng mục để mở trang chi tiết.',
    ],
  },
  {
    title: 'Công việc & Kế hoạch tuần',
    items: [
      'Xem công việc theo dạng danh sách, bảng Kanban hoặc biểu đồ Gantt; dùng bộ lọc và ô tìm kiếm để thu hẹp kết quả.',
      'Mở một công việc để cập nhật trạng thái, tiến độ, báo hoàn thành và trao đổi hoặc đính kèm tài liệu với người liên quan.',
      'Kế hoạch tuần gợi ý các việc đến hạn trong tuần để bạn sắp xếp thứ tự thực hiện.',
    ],
  },
  {
    title: 'Chấm công, Đơn từ & Phiếu lương',
    items: [
      'Chấm công vào và ra mỗi ngày; nếu công ty bật GPS, bạn cần ở trong phạm vi văn phòng.',
      'Gửi đơn nghỉ phép hoặc các đề nghị khác trong mục Đơn từ và theo dõi kết quả duyệt.',
      'Xem phiếu lương theo tháng trong mục Phiếu lương.',
    ],
  },
  {
    title: 'Thu chi, Dự án & Văn thư',
    items: [
      'Tạo khoản thu chi, gửi người duyệt và xác nhận khi đã thu hoặc đã chi thực tế.',
      'Theo dõi hồ sơ dự án, tiến độ, tài chính và thư viện tài liệu của từng dự án.',
      'Tra cứu sổ văn thư, lọc theo loại văn bản và theo dõi trạng thái xử lý trong mục Văn thư (theo quyền được cấp).',
    ],
  },
  {
    title: 'Phê duyệt & KPI',
    items: [
      'Người có quyền duyệt xem các công việc, đơn từ và khoản thu chi đang chờ trong mục Phê duyệt.',
      'Mục KPI hiển thị điểm và xếp loại theo tháng; nhấn “Cách tính KPI” để xem quy tắc tính điểm.',
    ],
  },
  {
    title: 'Cài đặt & Thông tin cá nhân',
    items: [
      'Đổi chế độ hiển thị Sáng, Tối hoặc theo Hệ thống và bật, tắt nhắc hạn công việc trong tab Chung.',
      'Cập nhật tên hiển thị, email liên hệ và ảnh đại diện trong trang Thông tin cá nhân.',
      'Quản trị viên thiết lập tài khoản, chi phí cố định, chấm công, ngân sách và lương ở các tab còn lại.',
    ],
  },
] as const;

export function UserGuidePopup({ onClose }: { onClose: () => void }) {
  const ui = useScreenStyles();
  const styles = useStyles();
  return <Modal visible transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
    <SafeAreaView style={styles.overlay}>
      <KeyboardViewport style={styles.center}>
        <View role="dialog" accessibilityLabel="Hướng dẫn sử dụng MarHub" accessibilityViewIsModal style={styles.panel}>
          <PopupHeader title="Hướng dẫn sử dụng MarHub" closeLabel="Đóng hướng dẫn sử dụng" onClose={onClose} />
          <PopupBody contentContainerStyle={styles.content} showsVerticalScrollIndicator>
            {guideSections.map(({ title, items }, index) => <View key={title} style={[styles.section, index > 0 && styles.divider]}>
              <Text accessibilityRole="header" style={[ui.label, styles.sectionTitle]}>{title}</Text>
              {items.map(item => <View key={item} style={styles.item}>
                <Text aria-hidden style={ui.muted}>•</Text>
                <Text style={[ui.muted, styles.itemText]}>{item}</Text>
              </View>)}
            </View>)}
          </PopupBody>
        </View>
      </KeyboardViewport>
    </SafeAreaView>
  </Modal>;
}

const useStyles = createThemedStyles(colors => StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(33, 25, 53, 0.45)' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 12 },
  panel: { width: '100%', maxWidth: 560, maxHeight: '95%', flexShrink: 1, paddingTop: 12,
    borderRadius: 16, overflow: 'hidden', backgroundColor: colors.paper },
  content: { padding: 16, gap: 16 },
  section: { gap: 6 },
  divider: { paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.line },
  sectionTitle: { color: colors.ink },
  item: { flexDirection: 'row', gap: 8 },
  itemText: { flex: 1 },
}));

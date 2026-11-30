import { Directory, File, Paths } from 'expo-file-system';
import { isAvailableAsync, shareAsync } from 'expo-sharing';
import { Platform } from 'react-native';

export type AttachmentFile = { bytes: Uint8Array; name: string; type: string };

const binaryType = 'application/octet-stream';
const mimePattern = /^[\w.+-]+\/[\w.+-]+$/;
const typesByExtension = new Map([
  ['pdf', 'application/pdf'], ['jpg', 'image/jpeg'], ['jpeg', 'image/jpeg'],
  ['png', 'image/png'], ['gif', 'image/gif'], ['webp', 'image/webp'],
  ['txt', 'text/plain'], ['csv', 'text/csv'],
  ['doc', 'application/msword'],
  ['docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  ['xls', 'application/vnd.ms-excel'],
  ['xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  ['ppt', 'application/vnd.ms-powerpoint'],
  ['pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'],
]);

export function attachmentMimeType(file: Pick<AttachmentFile, 'name' | 'type'>) {
  const type = file.type?.split(';')[0].trim().toLowerCase();
  if (type && type !== binaryType && mimePattern.test(type)) return type;
  const extension = /\.([a-z0-9]+)$/i.exec(file.name.trim())?.[1].toLowerCase();
  return typesByExtension.get(extension ?? '') ?? binaryType;
}

export function hasPdfHeader(bytes: Uint8Array) {
  return [37, 80, 68, 70, 45].every((byte, index) => bytes[index] === byte);
}

async function saveToAndroidDownloads(name: string, type: string, bytes: Uint8Array) {
  const { fs, media } = await import('react-native-blob-util');
  const source = new File(Paths.cache, `attachment-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  let uri: string | undefined;
  try {
    await source.write(bytes);
    uri = await media.createFile({ name, mimeType: type }, 'Download');
    if (!uri) throw new Error('Không tạo được tệp trong Tải xuống.');
    // cp throws when the copy fails; stat cannot be used on content:// URIs.
    await fs.cp(source.uri, uri);
  } catch (error) {
    if (uri) await fs.unlink(uri).catch(() => undefined);
    throw error;
  } finally {
    await fs.unlink(source.uri).catch(() => undefined);
  }
}

// Share-sheet copies live here until the next save; deleting them right after shareAsync would break the receiving app.
const shareFolder = () => new Directory(Paths.cache, 'attachment-share');

async function shareCopy(name: string, type: string, bytes: Uint8Array) {
  if (!await isAvailableAsync()) throw new Error('Thiết bị chưa hỗ trợ lưu tệp.');
  const root = shareFolder();
  if (root.exists) root.delete();
  const folder = new Directory(root, `${Date.now()}`);
  folder.create({ intermediates: true });
  const destination = new File(folder, name);
  destination.create();
  await destination.write(bytes);
  await shareAsync(destination.uri, { mimeType: type, dialogTitle: 'Lưu tệp đính kèm' });
}

export async function saveAttachment(file: AttachmentFile) {
  const name = file.name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim().replace(/^\.+$/, '_') || 'tep-dinh-kem';
  const type = attachmentMimeType(file);

  if (Platform.OS === 'web') {
    const url = URL.createObjectURL(new Blob([new Uint8Array(file.bytes)], { type: binaryType }));
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return;
  }

  if (Platform.OS === 'android' && Platform.Version >= 29) {
    try {
      await saveToAndroidDownloads(name, type, file.bytes);
      return 'Đã lưu tệp vào thư mục Tải xuống.';
    } catch {
      // The share sheet remains available if Android rejects the Downloads write.
    }
  }

  await shareCopy(name, type, file.bytes);
  return Platform.OS === 'android' ? 'Chọn nơi lưu tệp trong bảng chia sẻ.' : undefined;
}

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

const source = readFileSync(require.resolve('../src/utils/attachmentFile.ts'), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, verbatimModuleSyntax: false },
});

const cache = 'file:///cache';
const uri = 'content://media/external_primary/downloads/1';
const bytes = Uint8Array.of(0x50, 0x4b, 3, 4);
const file = { name: 'Mô tả / hệ thống.docx', type: 'application/octet-stream', bytes };
const docxType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

function androidSave({ createFile, copy, unlink, write, share }) {
  class File {
    constructor(folder, name) {
      this.uri = `${folder.uri}/${name}`;
    }
    create() {}
    write(bytes) {
      return write(this.uri, bytes);
    }
  }
  class Directory {
    constructor(parent, name) {
      this.uri = `${parent.uri}/${name}`;
      this.exists = false;
    }
    create() {}
    delete() {}
  }
  const mocks = {
    'react-native': { Platform: { OS: 'android', Version: 30 } },
    'expo-file-system': { Directory, File, Paths: { cache: { uri: cache } } },
    'expo-sharing': { isAvailableAsync: async () => true, shareAsync: share },
    'react-native-blob-util': { media: { createFile }, fs: { cp: copy, unlink } },
  };
  const exports = {};
  vm.runInNewContext(outputText, { exports, Error, require: name => mocks[name] });
  return exports.saveAttachment;
}

test('Android copies a DOCX into Downloads using its original bytes and inferred type', async () => {
  let cachedFile;
  const removed = [];
  const save = androidSave({
    async createFile(descriptor, collection) {
      assert.equal(descriptor.name, 'Mô tả _ hệ thống.docx');
      assert.equal(descriptor.mimeType, docxType);
      assert.equal(collection, 'Download');
      return uri;
    },
    async write(destination, data) {
      assert.match(destination, /^file:\/\/\/cache\/attachment-/);
      assert.equal(data, bytes);
      cachedFile = destination;
    },
    async copy(source, destination) {
      assert.equal(destination, uri);
      assert.equal(source, cachedFile);
    },
    async unlink(destination) { removed.push(destination); },
  });
  assert.equal(await save(file), 'Đã lưu tệp vào thư mục Tải xuống.');
  assert.deepEqual(removed, [cachedFile]);
});

test('Android falls back to the share sheet when the Downloads copy fails', async () => {
  let shared;
  const save = androidSave({
    async createFile() { return uri; },
    async write() {},
    async copy() { throw new Error('copy failed'); },
    async unlink() {},
    async share(path, options) { shared = { path, options }; },
  });
  assert.equal(await save(file), 'Chọn nơi lưu tệp trong bảng chia sẻ.');
  assert.match(shared.path, /^file:\/\/\/cache\/attachment-share\/\d+\/M/);
  assert.equal(shared.options.mimeType, docxType);
});

test('Android reports a failure when neither Downloads nor the share sheet works', async () => {
  const save = androidSave({
    async createFile() { throw new Error('Downloads is unavailable'); },
    async write() {},
    async unlink() {},
    async share() { throw new Error('no share'); },
  });
  await assert.rejects(save(file), /no share/);
});

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const lookup = new Int16Array(256).fill(-1);
for (let i = 0; i < alphabet.length; i++) lookup[alphabet.charCodeAt(i)] = i;
lookup['-'.charCodeAt(0)] = 62;
lookup['_'.charCodeAt(0)] = 63;

/** Decodes base64 without String.fromCharCode.apply, which overflows the Hermes stack on large files. */
export function base64ToBytes(input: string): Uint8Array {
  const text = input.replace(/^data:[^,]*,/, '').replace(/[\s=]+/g, '');
  if (text.length % 4 === 1) throw new Error('Dữ liệu base64 không hợp lệ.');
  const bytes = new Uint8Array(Math.floor(text.length * 3 / 4));
  let out = 0;
  let buffer = 0;
  let bits = 0;
  for (let i = 0; i < text.length; i++) {
    const value = lookup[text.charCodeAt(i) & 255];
    if (value < 0 || text.charCodeAt(i) > 255) throw new Error('Dữ liệu base64 không hợp lệ.');
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes[out++] = (buffer >> bits) & 255;
      buffer &= (1 << bits) - 1;
    }
  }
  return out === bytes.length ? bytes : bytes.subarray(0, out);
}

export function bytesToBase64(bytes: Uint8Array): string {
  const parts: string[] = [];
  const step = 3 * 8192;
  for (let start = 0; start < bytes.length; start += step) {
    const end = Math.min(bytes.length, start + step);
    let chunk = '';
    for (let i = start; i < end; i += 3) {
      const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
      chunk += alphabet[n >> 18] + alphabet[(n >> 12) & 63]
        + (i + 1 < bytes.length ? alphabet[(n >> 6) & 63] : '=')
        + (i + 2 < bytes.length ? alphabet[n & 63] : '=');
    }
    parts.push(chunk);
  }
  return parts.join('');
}

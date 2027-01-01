const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_DIRECTORY_SIGNATURE = 0x02014b50;
const MAX_EOCD_SEARCH = 66_000;
export const MAX_ARCHIVE_BYTES = 25 * 1024 * 1024;
const MAX_ENTRY_BYTES = 10 * 1024 * 1024;
const MAX_TOTAL_BYTES = 25 * 1024 * 1024;

/** Reads the entries of a (small) ZIP archive without adding a dependency. */
export async function readZipEntries(bytes) {
  if (bytes.byteLength > MAX_ARCHIVE_BYTES) {
    throw new Error('The workflow artifact is too large.');
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const searchStart = Math.max(0, bytes.length - MAX_EOCD_SEARCH);

  let eocdOffset = -1;
  for (let offset = bytes.length - 22; offset >= searchStart; offset -= 1) {
    if (view.getUint32(offset, true) === EOCD_SIGNATURE) {
      eocdOffset = offset;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('The artifact is not a valid zip archive.');
  }

  const entryCount = view.getUint16(eocdOffset + 10, true);
  const centralDirectoryOffset = view.getUint32(eocdOffset + 16, true);
  const entries = new Map();
  let offset = centralDirectoryOffset;
  let totalBytes = 0;

  for (let index = 0; index < entryCount; index += 1) {
    if (offset + 46 > bytes.byteLength) {
      throw new Error('The artifact zip is corrupt.');
    }
    if (view.getUint32(offset, true) !== CENTRAL_DIRECTORY_SIGNATURE) {
      throw new Error('The artifact zip is corrupt.');
    }

    const method = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    if (localOffset + 30 > bytes.byteLength) {
      throw new Error('The artifact zip is corrupt.');
    }
    const name = new TextDecoder().decode(
      bytes.subarray(offset + 46, offset + 46 + nameLength),
    );

    const localNameLength = view.getUint16(localOffset + 26, true);
    const localExtraLength = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    if (dataStart + compressedSize > bytes.byteLength) {
      throw new Error('The artifact zip is corrupt.');
    }
    const compressed = bytes.subarray(dataStart, dataStart + compressedSize);

    let data;
    if (method === 0) {
      if (compressedSize > MAX_ENTRY_BYTES || totalBytes + compressedSize > MAX_TOTAL_BYTES) {
        throw new Error('The workflow artifact contains an oversized entry.');
      }
      data = compressed;
      totalBytes += compressedSize;
    } else if (method === 8) {
      if (typeof DecompressionStream === 'undefined') {
        throw new Error('ZIP decompression is not available.');
      }
      try {
        const stream = new DecompressionStream('deflate-raw');
        const decompressed = new Response(compressed).body.pipeThrough(stream);
        data = new Uint8Array(await new Response(decompressed).arrayBuffer());
      } catch {
        throw new Error('The workflow zip entry could not be decompressed.');
      }
      if (data.byteLength > MAX_ENTRY_BYTES || totalBytes + data.byteLength > MAX_TOTAL_BYTES) {
        throw new Error('The workflow artifact contains an oversized entry.');
      }
      totalBytes += data.byteLength;
    } else {
      throw new Error(`Unsupported zip compression method ${method}.`);
    }

    entries.set(name, data);
    offset += 46 + nameLength + extraLength + commentLength;
  }

  return entries;
}
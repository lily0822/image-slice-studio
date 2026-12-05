/* ZIP STORE format: PNG data is already compressed. */
(function (root) {
  "use strict";
  const table = Uint32Array.from({ length: 256 }, (_, n) => {
    for (let i = 0; i < 8; i++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1;
    return n;
  });
  const LIMIT = 0xffffffff;
  const encoder = new TextEncoder();

  function crc32(bytes) {
    let crc = LIMIT;
    for (const byte of bytes) crc = (crc >>> 8) ^ table[(crc ^ byte) & 255];
    return (crc ^ LIMIT) >>> 0;
  }

  async function sliceZip(files) {
    if (files.length > 65535) throw new Error("區塊太多，請分批下載。");
    const parts = [], directory = [];
    let offset = 0, directorySize = 0;
    const date = new Date();
    const dosDate = ((Math.max(1980, Math.min(2107, date.getFullYear())) - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
    const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
    for (const file of files) {
      const name = encoder.encode(file.name), size = file.blob.size;
      if (name.length > 65535 || offset + size + 30 + name.length > LIMIT) throw new Error("檔案太大，請分批下載。");
      const crc = crc32(new Uint8Array(await file.blob.arrayBuffer()));
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true);
      local.setUint16(4, 20, true);
      local.setUint16(6, 0x800, true);
      local.setUint16(10, dosTime, true); local.setUint16(12, dosDate, true);
      local.setUint32(14, crc, true);
      local.setUint32(18, size, true); local.setUint32(22, size, true);
      local.setUint16(26, name.length, true);

      const central = new DataView(new ArrayBuffer(46));
      central.setUint32(0, 0x02014b50, true);
      central.setUint16(4, 20, true); central.setUint16(6, 20, true);
      central.setUint16(8, 0x800, true);
      central.setUint16(12, dosTime, true); central.setUint16(14, dosDate, true);
      central.setUint32(16, crc, true);
      central.setUint32(20, size, true); central.setUint32(24, size, true);
      central.setUint16(28, name.length, true);
      central.setUint32(42, offset, true);

      parts.push(local.buffer, name, file.blob);
      directory.push(central.buffer, name);
      directorySize += 46 + name.length;
      offset += 30 + name.length + size;
    }
    if (offset + directorySize + 22 > LIMIT) throw new Error("檔案太大，請分批下載。");
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, directorySize, true); end.setUint32(16, offset, true);
    return new Blob([...parts, ...directory, end.buffer], { type: "application/zip" });
  }

  if (typeof module !== "undefined" && module.exports) module.exports = sliceZip;
  else root.sliceZip = sliceZip;
})(globalThis);

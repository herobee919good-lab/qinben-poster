(function () {
  'use strict';

  const bridge = window.Qinben3DAndroid;
  const hasGenericImageExport = Boolean(
    bridge
    && typeof bridge.beginImageExport === 'function'
    && typeof bridge.appendImageExport === 'function'
    && typeof bridge.finishImageExport === 'function'
    && typeof bridge.abortImageExport === 'function'
  );
  if (!hasGenericImageExport) return;
  document.documentElement.classList.add('is-android-host');

  function nextFrame() {
    return new Promise((resolve) => requestAnimationFrame(() => resolve()));
  }

  function normalizeMimeType(blob, fileName) {
    let mimeType = String(blob.type || '').split(';')[0].trim().toLowerCase();
    if (!mimeType) {
      if (/\.png$/i.test(fileName)) mimeType = 'image/png';
      else if (/\.jpe?g$/i.test(fileName)) mimeType = 'image/jpeg';
    }
    if (mimeType !== 'image/png' && mimeType !== 'image/jpeg') {
      throw new Error('Android 端目前只支持保存 PNG 和 JPG 图片。');
    }
    return mimeType;
  }

  async function saveBlob(blob, fileName) {
    if (!(blob instanceof Blob)) throw new Error('没有可保存的图片数据。');
    const safeName = String(fileName || '').trim();
    if (!safeName) throw new Error('保存文件名不能为空。');
    const mimeType = normalizeMimeType(blob, safeName);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const chunkBytes = 192 * 1024;
    let started = false;
    try {
      bridge.beginImageExport(safeName, mimeType);
      started = true;
      let chunkIndex = 0;
      for (let offset = 0; offset < bytes.length; offset += chunkBytes) {
        const part = bytes.subarray(offset, Math.min(bytes.length, offset + chunkBytes));
        let binary = '';
        for (let index = 0; index < part.length; index += 0x8000) {
          binary += String.fromCharCode.apply(
            null,
            part.subarray(index, Math.min(part.length, index + 0x8000))
          );
        }
        bridge.appendImageExport(btoa(binary));
        chunkIndex += 1;
        if ((chunkIndex & 3) === 0) await nextFrame();
      }
      const location = bridge.finishImageExport();
      started = false;
      if (!location) throw new Error('系统相册没有返回保存位置。');
      return String(location);
    } catch (error) {
      if (started) {
        try { bridge.abortImageExport(); } catch (abortError) { /* ignore cleanup failure */ }
      }
      throw error;
    }
  }

  window.QinbenPosterHasContent = function () {
    if (document.querySelectorAll('.upload-card.has-image').length > 0) return true;
    const galleryCount = document.getElementById('galleryCount');
    if (!galleryCount) return false;
    const match = String(galleryCount.textContent || '').match(/\d+/);
    return Boolean(match && Number(match[0]) > 0);
  };

  window.QinbenHost = Object.freeze({ saveBlob });
})();

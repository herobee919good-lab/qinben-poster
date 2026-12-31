      /* =========================================================
         Photo 3D: parent-canvas layered preview and Live Photo export
      ========================================================= */
      const PHOTO3D_VIDEO = {
        width: 1080,
        height: 1920,
        fps: 30,
        duration: 3,
        bitrate: 8_000_000
      };
      const PHOTO3D_GROUPS = {
        mother: { z: .46, parent: null },
        accent: { z: .46, parent: 'mother' },
        father: { z: .82, parent: null },
        accent2: { z: .82, parent: 'father' }
      };
      const PHOTO3D_TIER_EDGE = { preview: 720, export: 1100 };
      const PHOTO3D_SWAY_GAIN = 1.5;
      const PHOTO3D_SWAY_BASE = { x: .92, y: .18 };
      const PHOTO3D_STRENGTH = 2;
      const PHOTO3D_THICKNESS = .7;
      const PHOTO3D = {
        active: false,
        current: { x: 0, y: 0 },
        target: { x: 0, y: 0 },
        pointerTarget: { x: 0, y: 0 },
        pointerInside: false,
        dragging: false,
        pointerId: null,
        raf: 0,
        lastTick: 0,
        startedAt: 0,
        busy: false,
        preparing: { preview: null, export: null },
        models: new WeakMap(),
        lastSaved: null,
        warnedOpaque: false,
        originalOverlayLabel: ''
      };
      state.photo3d = PHOTO3D;

      const photo3dEls = {
        stage: document.querySelector('.stage'),
        launcher: document.getElementById('photo3dLauncherBtn'),
        share: document.getElementById('photo3dShareBtn'),
        exportBar: document.querySelector('.export-bar'),
        exportLabel: document.getElementById('exportBtnLabel')
      };

      function photo3dHasPhotos() {
        return getVisualOrder().length > 0;
      }

      function photo3dSyncOutputs() {
        const active = Boolean(PHOTO3D.active);
        if (photo3dEls.launcher) {
          photo3dEls.launcher.textContent = active ? '退出 3D' : '开启 3D';
          photo3dEls.launcher.setAttribute('aria-pressed', active ? 'true' : 'false');
          photo3dEls.launcher.setAttribute('aria-label', active ? '退出 3D 短片' : '开启 3D 短片');
          photo3dEls.launcher.disabled = Boolean(PHOTO3D.busy);
        }
        if (photo3dEls.exportBar) photo3dEls.exportBar.hidden = !active;
        if (photo3dEls.share) {
          photo3dEls.share.hidden = !(
            active
            && PHOTO3D.lastSaved
            && !PHOTO3D.busy
            && window.Qinben3DAndroid
            && typeof window.Qinben3DAndroid.shareLastLivePhoto === 'function'
          );
        }
      }

      /* ---------- depth models ---------- */
      function photo3dMakeCanvas(width, height) {
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(width));
        canvas.height = Math.max(1, Math.round(height));
        return canvas;
      }

      function photo3dBuildGeometry(sourceCanvas, tier) {
        const maxEdge = PHOTO3D_TIER_EDGE[tier] || PHOTO3D_TIER_EDGE.preview;
        const scale = Math.min(1, maxEdge / Math.max(sourceCanvas.width, sourceCanvas.height));
        const width = Math.max(2, Math.round(sourceCanvas.width * scale));
        const height = Math.max(2, Math.round(sourceCanvas.height * scale));

        const work = photo3dMakeCanvas(width, height);
        const workCtx = work.getContext('2d', { willReadFrequently: true });
        workCtx.imageSmoothingEnabled = true;
        workCtx.imageSmoothingQuality = 'high';
        workCtx.drawImage(sourceCanvas, 0, 0, width, height);

        const lowMax = 320;
        const lowScale = Math.min(1, lowMax / Math.max(width, height));
        const lw = Math.max(4, Math.round(width * lowScale));
        const lh = Math.max(4, Math.round(height * lowScale));
        const lowCanvas = photo3dMakeCanvas(lw, lh);
        const lowCtx = lowCanvas.getContext('2d', { willReadFrequently: true });
        lowCtx.imageSmoothingEnabled = true;
        lowCtx.imageSmoothingQuality = 'high';
        lowCtx.drawImage(work, 0, 0, lw, lh);
        const lowData = lowCtx.getImageData(0, 0, lw, lh).data;
        let borderTotal = 0;
        let borderOpaque = 0;
        const countBorder = (x, y) => {
          borderTotal += 1;
          if (lowData[(y * lw + x) * 4 + 3] >= 240) borderOpaque += 1;
        };
        for (let x = 0; x < lw; x += 1) {
          countBorder(x, 0);
          countBorder(x, lh - 1);
        }
        for (let y = 1; y < lh - 1; y += 1) {
          countBorder(0, y);
          countBorder(lw - 1, y);
        }
        const isCard = borderTotal > 0 && borderOpaque / borderTotal > .68;

        const wall = photo3dMakeCanvas(width, height);
        const wallCtx = wall.getContext('2d');
        const gradient = wallCtx.createLinearGradient(0, 0, width, height);
        gradient.addColorStop(0, '#405235');
        gradient.addColorStop(.48, '#26351f');
        gradient.addColorStop(1, '#0b1009');
        wallCtx.fillStyle = gradient;
        wallCtx.fillRect(0, 0, width, height);
        wallCtx.globalCompositeOperation = 'destination-in';
        wallCtx.drawImage(work, 0, 0);
        wallCtx.globalCompositeOperation = 'source-over';

        const pad = Math.max(3, Math.round(Math.max(width, height) * .05));
        const shadow = photo3dMakeCanvas(width + pad * 2, height + pad * 2);
        const shadowCtx = shadow.getContext('2d');
        if ('filter' in shadowCtx) {
          shadowCtx.filter = `blur(${Math.max(4, Math.round(Math.max(width, height) * .024))}px)`;
        }
        shadowCtx.drawImage(wall, pad, pad);
        if ('filter' in shadowCtx) shadowCtx.filter = 'none';
        shadowCtx.globalCompositeOperation = 'source-in';
        shadowCtx.fillStyle = 'rgba(17, 14, 11, .78)';
        shadowCtx.fillRect(0, 0, shadow.width, shadow.height);
        shadowCtx.globalCompositeOperation = 'source-over';

        return {
          work,
          wall,
          shadow,
          pad,
          width,
          height,
          w: width,
          h: height,
          isCard
        };
      }

      function photo3dGetModel(sourceCanvas, tier) {
        if (!sourceCanvas) return null;
        let entry = PHOTO3D.models.get(sourceCanvas);
        if (!entry) {
          entry = {};
          PHOTO3D.models.set(sourceCanvas, entry);
        }
        let geometry = entry[tier];
        if (!geometry) {
          try {
            geometry = photo3dBuildGeometry(sourceCanvas, tier);
            entry[tier] = geometry;
          } catch (error) {
            console.warn('3D depth model generation failed:', error);
            return null;
          }
        }
        return geometry;
      }

      async function photo3dPrepare(tier) {
        if (PHOTO3D.preparing[tier]) return PHOTO3D.preparing[tier];
        const run = (async () => {
          const keys = getVisualOrder();
          if (!keys.length) return false;
          await nextPaint();
          for (const key of keys) {
            const layer = state.layers[key];
            if (!layer || !layer.displayCanvas) continue;
            if (!photo3dGetModel(layer.displayCanvas, tier)) continue;
            await nextPaint();
          }
          let opaque = 0;
          for (const key of keys) {
            const layer = state.layers[key];
            const model = layer && layer.displayCanvas
              ? photo3dGetModel(layer.displayCanvas, tier) : null;
            if (model && model.isCard) opaque += 1;
          }
          if (opaque > 0 && !PHOTO3D.warnedOpaque) {
            PHOTO3D.warnedOpaque = true;
            showToast(`有 ${opaque} 张照片背景不透明，将按相纸厚度处理。`, 'info');
          }
          if (PHOTO3D.active && tier === 'preview') requestRender();
          return true;
        })();
        PHOTO3D.preparing[tier] = run;
        try {
          return await run;
        } finally {
          PHOTO3D.preparing[tier] = null;
        }
      }

      /* ---------- parent-canvas 3D painter ---------- */
      function photo3dDrawLeaf(ctx, key, model, tier, view) {
        const layer = state.layers[key];
        const geometry = getLayerGeometry(key);
        if (!layer || !geometry || !model) return;
        const group = PHOTO3D_GROUPS[key] || { z: .5, parent: null };
        const parentLayer = group.parent ? state.layers[group.parent] : null;
        const hasParentSurface = Boolean(parentLayer && parentLayer.displayCanvas);
        const drawShadow = !group.parent || !hasParentSurface;
        const strength = PHOTO3D_STRENGTH;
        const thickness = PHOTO3D_THICKNESS;
        const vx = clamp(Number(view.x) || 0, -PHOTO3D_SWAY_GAIN, PHOTO3D_SWAY_GAIN);
        const vy = clamp(Number(view.y) || 0, -PHOTO3D_SWAY_GAIN, PHOTO3D_SWAY_GAIN);
        const dx = vx * 26 * strength * group.z;
        const dy = vy * 15 * strength * group.z;
        const thicknessPx = (2 + 22 * thickness) * (.52 + .48 * group.z);
        const ex = thicknessPx * (.5 - vx * .22);
        const ey = thicknessPx * (.62 - vy * .16);
        const scaleX = geometry.w / model.w;
        const scaleY = geometry.h / model.h;
        const steps = tier === 'export'
          ? Math.max(6, Math.round(10 + thickness * 12))
          : Math.max(4, Math.round(6 + thickness * 8));
        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.translate(layer.cx * W + dx, layer.cy * H + dy);
        ctx.rotate((layer.rotation * Math.PI) / 180);
        if (drawShadow) {
          ctx.save();
          ctx.globalAlpha = Math.min(.7, .3 + thickness * .32 + group.z * .12);
          ctx.drawImage(
            model.shadow,
            -geometry.w / 2 - model.pad * scaleX + ex * .9 - vx * 5 * strength * group.z,
            -geometry.h / 2 - model.pad * scaleY + ey * 1.15 - vy * 4 * strength * group.z,
            model.shadow.width * scaleX,
            model.shadow.height * scaleY
          );
          ctx.restore();
        }
        for (let step = steps; step >= 1; step -= 1) {
          const fraction = step / steps;
          ctx.drawImage(
            model.wall,
            -geometry.w / 2 + ex * fraction,
            -geometry.h / 2 + ey * fraction,
            geometry.w,
            geometry.h
          );
        }
        ctx.drawImage(model.work, -geometry.w / 2, -geometry.h / 2, geometry.w, geometry.h);
        ctx.restore();
      }

      function drawParentPhotos3D(ctx, tier, view) {
        for (const key of getVisualOrder()) {
          const layer = state.layers[key];
          if (!layer || !layer.displayCanvas) continue;
          const model = photo3dGetModel(layer.displayCanvas, tier)
            || photo3dGetModel(layer.displayCanvas, 'preview');
          if (!model) {
            drawImageLayer(ctx, key, tier === 'export' ? PHOTO3D_VIDEO.width / W : 1);
            continue;
          }
          photo3dDrawLeaf(ctx, key, model, tier, view);
        }
      }

      function drawPoster(ctx, options = {}) {
        const requestedScale = Number(options.pixelScale);
        const pixelScale = Number.isFinite(requestedScale) && requestedScale > 0 ? requestedScale : 1;
        const use3D = Boolean(options.photo3dView)
          || Boolean(state.photo3d && state.photo3d.active && options.photo3d !== false);
        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.clearRect(0, 0, W, H);
        drawBackground(ctx, W, H, state.background, 1);
        refreshLabelLayouts();
        drawLayoutBackdrop(ctx);
        if (galleryIsActive()) {
          drawGallery(ctx, pixelScale);
        } else {
          if (use3D) {
            drawParentPhotos3D(
              ctx,
              options.photo3dQuality || 'preview',
              options.photo3dView || state.photo3d.current
            );
          } else {
            for (const key of getVisualOrder()) {
              drawImageLayer(ctx, key, pixelScale);
            }
          }
          drawLabels(ctx, pixelScale);
        }
        drawFixedTypography(ctx, pixelScale);
        ctx.restore();
      }

      /* ---------- preview motion ---------- */
      function photo3dSwayView(angle) {
        return {
          x: Math.sin(angle) * PHOTO3D_SWAY_BASE.x * PHOTO3D_SWAY_GAIN,
          y: Math.sin(angle * 2 + Math.PI / 2) * PHOTO3D_SWAY_BASE.y * PHOTO3D_SWAY_GAIN
        };
      }

      function photo3dAutoView(now) {
        const elapsed = Math.max(0, now - PHOTO3D.startedAt);
        const u = (elapsed % (PHOTO3D_VIDEO.duration * 1000)) / (PHOTO3D_VIDEO.duration * 1000);
        const angle = u * TAU;
        return photo3dSwayView(angle);
      }

      function photo3dScheduleLoop() {
        if (!PHOTO3D.active || PHOTO3D.raf) return;
        PHOTO3D.raf = requestAnimationFrame(photo3dTick);
      }

      function photo3dTick(now) {
        PHOTO3D.raf = 0;
        if (!PHOTO3D.active) return;
        if (now - PHOTO3D.lastTick < 30) {
          photo3dScheduleLoop();
          return;
        }
        PHOTO3D.lastTick = now;
        let target;
        if (PHOTO3D.dragging || PHOTO3D.pointerInside) {
          target = PHOTO3D.pointerTarget;
        } else {
          target = photo3dAutoView(now);
        }
        const ease = 1 - Math.exp(-.033 * 7.5);
        PHOTO3D.current.x += (target.x - PHOTO3D.current.x) * ease;
        PHOTO3D.current.y += (target.y - PHOTO3D.current.y) * ease;
        requestRender();
        photo3dScheduleLoop();
      }

      function photo3dSetPointerTarget(event) {
        const rect = els.posterFrame.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        PHOTO3D.pointerTarget = {
          x: clamp(((event.clientX - rect.left) / rect.width) * 2 - 1, -1, 1),
          y: clamp(((event.clientY - rect.top) / rect.height) * 2 - 1, -1, 1)
        };
        if (!PHOTO3D.raf) photo3dScheduleLoop();
      }

      function photo3dEndPointer(event) {
        if (!PHOTO3D.dragging) return;
        if (event && event.pointerId !== PHOTO3D.pointerId) return;
        PHOTO3D.dragging = false;
        PHOTO3D.pointerId = null;
        els.posterFrame.classList.remove('is-dragging');
        if (event && event.pointerType !== 'mouse') PHOTO3D.pointerInside = false;
        PHOTO3D.pointerTarget = { x: 0, y: 0 };
        if (!PHOTO3D.raf) photo3dScheduleLoop();
      }

      function photo3dPointerDown(event) {
        if (!PHOTO3D.active) return;
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        event.preventDefault();
        PHOTO3D.dragging = true;
        PHOTO3D.pointerId = event.pointerId;
        PHOTO3D.pointerInside = true;
        els.posterFrame.classList.add('is-dragging');
        try { els.posterFrame.setPointerCapture(event.pointerId); } catch (error) { /* ignore */ }
        photo3dSetPointerTarget(event);
      }

      function photo3dPointerMove(event) {
        if (!PHOTO3D.active) return;
        if (PHOTO3D.dragging) {
          if (event.pointerId !== PHOTO3D.pointerId) return;
          event.preventDefault();
          photo3dSetPointerTarget(event);
          return;
        }
        if (event.pointerType === 'mouse') {
          PHOTO3D.pointerInside = true;
          photo3dSetPointerTarget(event);
        }
      }

      function photo3dPointerLeave(event) {
        if (!PHOTO3D.active || PHOTO3D.dragging) return;
        PHOTO3D.pointerInside = false;
        PHOTO3D.pointerTarget = { x: 0, y: 0 };
        if (!PHOTO3D.raf) photo3dScheduleLoop();
      }

      function photo3dEnter() {
        if (PHOTO3D.active || PHOTO3D.busy) return;
        if (!photo3dHasPhotos()) {
          showToast('请先上传母本或父本照片，再开启 3D。', 'error');
          return;
        }
        PHOTO3D.active = true;
        PHOTO3D.originalOverlayLabel = els.overlay.getAttribute('aria-label') || '';
        clearSelection();
        PHOTO3D.startedAt = performance.now();
        PHOTO3D.lastTick = 0;
        PHOTO3D.current = { x: 0, y: 0 };
        PHOTO3D.target = { x: 0, y: 0 };
        PHOTO3D.pointerTarget = { x: 0, y: 0 };
        PHOTO3D.pointerInside = false;
        PHOTO3D.dragging = false;
        PHOTO3D.pointerId = null;
        PHOTO3D.warnedOpaque = false;
        els.posterFrame.classList.add('is-photo3d');
        els.posterFrame.classList.remove('is-dragging');
        if (photo3dEls.stage) photo3dEls.stage.classList.add('is-photo3d');
        els.overlay.setAttribute('aria-label', '3D 短片预览。拖动画面改变叶片视角。');
        els.overlay.style.pointerEvents = 'none';
        photo3dSyncOutputs();
        requestRender();
        photo3dPrepare('preview');
        photo3dScheduleLoop();
      }

      function photo3dExit() {
        if (!PHOTO3D.active || PHOTO3D.busy) return;
        PHOTO3D.active = false;
        if (PHOTO3D.raf) cancelAnimationFrame(PHOTO3D.raf);
        PHOTO3D.raf = 0;
        PHOTO3D.dragging = false;
        PHOTO3D.pointerId = null;
        PHOTO3D.pointerInside = false;
        PHOTO3D.pointerTarget = { x: 0, y: 0 };
        PHOTO3D.current = { x: 0, y: 0 };
        PHOTO3D.target = { x: 0, y: 0 };
        els.posterFrame.classList.remove('is-photo3d', 'is-dragging');
        if (photo3dEls.stage) photo3dEls.stage.classList.remove('is-photo3d');
        els.overlay.style.pointerEvents = '';
        els.overlay.style.cursor = 'default';
        els.overlay.setAttribute('aria-label', PHOTO3D.originalOverlayLabel || '海报编辑画布');
        photo3dSyncOutputs();
        requestRender();
      }

      function openImportSource(kind, key) {
        if (kind === 'material') {
          openFilePicker(key);
          return;
        }
        showToast('这个测试页只保留亲本画布的本机图片导入。', 'info');
      }

      /* ---------- MP4 encoding ---------- */
      function photo3dViewAt(frameIndex, totalFrames) {
        const angle = (frameIndex / totalFrames) * TAU;
        return photo3dSwayView(angle);
      }

      function photo3dRenderVideoFrame(canvas, ctx, view) {
        const pixelScale = PHOTO3D_VIDEO.width / W;
        ctx.save();
        ctx.setTransform(pixelScale, 0, 0, pixelScale, 0, 0);
        drawPoster(ctx, {
          pixelScale,
          photo3dView: view,
          photo3dQuality: 'export'
        });
        ctx.restore();
      }

      function photo3dRenderStillCanvas() {
        const canvas = photo3dMakeCanvas(PHOTO3D_VIDEO.width, PHOTO3D_VIDEO.height);
        const ctx = canvas.getContext('2d', { alpha: false });
        const totalFrames = PHOTO3D_VIDEO.fps * PHOTO3D_VIDEO.duration;
        photo3dRenderVideoFrame(
          canvas,
          ctx,
          photo3dViewAt(0, totalFrames)
        );
        return canvas;
      }

      function photo3dMotionPhotoXmp(videoLength) {
        return [
          '<x:xmpmeta xmlns:x="adobe:ns:meta/">',
          '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">',
          '<rdf:Description rdf:about=""',
          ' xmlns:GCamera="http://ns.google.com/photos/1.0/camera/"',
          ' xmlns:Container="http://ns.google.com/photos/1.0/container/"',
          ' xmlns:Item="http://ns.google.com/photos/1.0/container/item/"',
          ' GCamera:MotionPhoto="1"',
          ' GCamera:MotionPhotoVersion="1"',
          ' GCamera:MotionPhotoPresentationTimestampUs="0"',
          ' GCamera:MicroVideo="1"',
          ' GCamera:MicroVideoVersion="1"',
          ` GCamera:MicroVideoOffset="${videoLength}"`,
          ' GCamera:MicroVideoPresentationTimestampUs="0">',
          '<Container:Directory><rdf:Seq>',
          '<rdf:li rdf:parseType="Resource"><Container:Item Item:Semantic="Primary" Item:Mime="image/jpeg" Item:Length="0" Item:Padding="0"/></rdf:li>',
          `<rdf:li rdf:parseType="Resource"><Container:Item Item:Semantic="MotionPhoto" Item:Mime="video/mp4" Item:Length="${videoLength}" Item:Padding="0"/></rdf:li>`,
          '</rdf:Seq></Container:Directory>',
          '</rdf:Description></rdf:RDF></x:xmpmeta>'
        ].join('\n');
      }

      function photo3dInjectXmp(jpegBytes, xml) {
        if (!jpegBytes || jpegBytes.length < 4 || jpegBytes[0] !== 0xff || jpegBytes[1] !== 0xd8) {
          throw new Error('生成的静态画面不是有效 JPEG');
        }
        const encoder = new TextEncoder();
        const identifier = encoder.encode('http://ns.adobe.com/xap/1.0/\0');
        const xmlBytes = encoder.encode(xml);
        const payloadLength = identifier.length + xmlBytes.length;
        if (payloadLength + 2 > 0xffff) throw new Error('XMP 元数据过大');
        const segment = new Uint8Array(4 + payloadLength);
        segment[0] = 0xff;
        segment[1] = 0xe1;
        segment[2] = (payloadLength + 2) >> 8;
        segment[3] = (payloadLength + 2) & 0xff;
        segment.set(identifier, 4);
        segment.set(xmlBytes, 4 + identifier.length);

        // Keep a JFIF APP0 first if present, then insert XMP before the image data.
        let at = 2;
        if (jpegBytes[at] === 0xff && jpegBytes[at + 1] === 0xe0) {
          if (at + 4 > jpegBytes.length) throw new Error('JPEG APP0 段不完整');
          const app0Length = 2 + ((jpegBytes[at + 2] << 8) | jpegBytes[at + 3]);
          if (app0Length < 4 || at + app0Length > jpegBytes.length) {
            throw new Error('JPEG APP0 段长度无效');
          }
          at += app0Length;
        }
        const out = new Uint8Array(jpegBytes.length + segment.length);
        out.set(jpegBytes.subarray(0, at), 0);
        out.set(segment, at);
        out.set(jpegBytes.subarray(at), at + segment.length);
        return out;
      }

      async function photo3dBuildMotionPhotoJpeg(videoBlob) {
        const mp4 = new Uint8Array(await videoBlob.arrayBuffer());
        if (mp4.length < 1024 || String.fromCharCode(mp4[4], mp4[5], mp4[6], mp4[7]) !== 'ftyp') {
          throw new Error('动态视频数据无效');
        }
        const jpegBlob = await new Promise((resolve, reject) => {
          photo3dRenderStillCanvas().toBlob((blob) => {
            if (blob) resolve(blob);
            else reject(new Error('无法生成 JPEG 静态画面'));
          }, 'image/jpeg', .95);
        });
        if (!jpegBlob || jpegBlob.size < 1024) throw new Error('生成的静态画面为空');
        const jpegBytes = new Uint8Array(await jpegBlob.arrayBuffer());
        const withXmp = photo3dInjectXmp(jpegBytes, photo3dMotionPhotoXmp(mp4.length));
        return new Blob([withXmp, mp4], { type: 'image/jpeg' });
      }

      async function photo3dFindAvcConfig() {
        if (!('VideoEncoder' in window)) return null;
        const codecs = ['avc1.640028', 'avc1.4D4028', 'avc1.42E028'];
        for (const codec of codecs) {
          const config = {
            codec,
            width: PHOTO3D_VIDEO.width,
            height: PHOTO3D_VIDEO.height,
            bitrate: PHOTO3D_VIDEO.bitrate,
            framerate: PHOTO3D_VIDEO.fps,
            avc: { format: 'avc' }
          };
          try {
            const support = await VideoEncoder.isConfigSupported(config);
            if (support && support.supported) return config;
          } catch (error) {
            /* try the next AVC profile */
          }
        }
        return null;
      }

      async function photo3dEncodeWithWebCodecs(config) {
        const muxerApi = window.Mp4Muxer;
        if (!muxerApi || typeof muxerApi.Muxer !== 'function') {
          throw new Error('MP4 封装代码没有加载');
        }
        const canvas = photo3dMakeCanvas(PHOTO3D_VIDEO.width, PHOTO3D_VIDEO.height);
        const ctx = canvas.getContext('2d', { alpha: false });
        const target = new muxerApi.ArrayBufferTarget();
        const muxer = new muxerApi.Muxer({
          target,
          video: {
            codec: 'avc',
            width: PHOTO3D_VIDEO.width,
            height: PHOTO3D_VIDEO.height
          },
          fastStart: 'in-memory'
        });
        let encoderError = null;
        const encoder = new VideoEncoder({
          output: (chunk, meta) => {
            muxer.addVideoChunk(chunk, meta);
          },
          error: (error) => {
            encoderError = error || new Error('H.264 编码失败');
          }
        });
        encoder.configure(config);
        const totalFrames = PHOTO3D_VIDEO.fps * PHOTO3D_VIDEO.duration;
        try {
          for (let index = 0; index < totalFrames; index += 1) {
            if (encoderError) throw encoderError;
            const view = photo3dViewAt(index, totalFrames);
            photo3dRenderVideoFrame(canvas, ctx, view);
            const frame = new VideoFrame(canvas, {
              timestamp: Math.round((index * 1_000_000) / PHOTO3D_VIDEO.fps),
              duration: Math.round(1_000_000 / PHOTO3D_VIDEO.fps)
            });
            encoder.encode(frame, { keyFrame: index % PHOTO3D_VIDEO.fps === 0 });
            frame.close();
            while (encoder.encodeQueueSize > 4) {
              await new Promise((resolve) => setTimeout(resolve, 2));
            }
            if (index % 10 === 0) {
              await new Promise((resolve) => setTimeout(resolve, 0));
            }
          }
          await encoder.flush();
          if (encoderError) throw encoderError;
        } finally {
          try {
            if (encoder.state !== 'closed') encoder.close();
          } catch (error) { /* ignore */ }
        }
        muxer.finalize();
        return new Blob([target.buffer], { type: 'video/mp4' });
      }

      function photo3dFindMediaRecorderMime() {
        if (!('MediaRecorder' in window)) return '';
        const candidates = [
          'video/mp4;codecs=avc1.640028',
          'video/mp4;codecs=avc1.42E01E',
          'video/mp4;codecs=avc1',
          'video/mp4'
        ];
        for (const type of candidates) {
          try {
            if (MediaRecorder.isTypeSupported(type)) return type;
          } catch (error) { /* keep checking */ }
        }
        return '';
      }

      async function photo3dRecordWithMediaRecorder(mimeType) {
        const canvas = photo3dMakeCanvas(PHOTO3D_VIDEO.width, PHOTO3D_VIDEO.height);
        const ctx = canvas.getContext('2d', { alpha: false });
        const totalFrames = PHOTO3D_VIDEO.fps * PHOTO3D_VIDEO.duration;
        photo3dRenderVideoFrame(
          canvas,
          ctx,
          photo3dViewAt(0, totalFrames)
        );
        if (typeof canvas.captureStream !== 'function') {
          throw new Error('当前浏览器不能采集画布视频');
        }
        const stream = canvas.captureStream(PHOTO3D_VIDEO.fps);
        const recorder = new MediaRecorder(stream, {
          mimeType,
          videoBitsPerSecond: PHOTO3D_VIDEO.bitrate
        });
        const chunks = [];
        let recorderError = null;
        recorder.addEventListener('dataavailable', (event) => {
          if (event.data && event.data.size) chunks.push(event.data);
        });
        recorder.addEventListener('error', (event) => {
          recorderError = event.error || new Error('MP4 录制失败');
        });
        const stopped = new Promise((resolve, reject) => {
          recorder.addEventListener('stop', resolve, { once: true });
          recorder.addEventListener('error', () => reject(recorderError || new Error('MP4 录制失败')), { once: true });
        });
        recorder.start(250);
        const startedAt = performance.now();
        await new Promise((resolve) => {
          const tick = (now) => {
            if (recorderError) {
              resolve();
              return;
            }
            const elapsed = (now - startedAt) / 1000;
            if (elapsed >= PHOTO3D_VIDEO.duration) {
              resolve();
              return;
            }
            const frameIndex = Math.floor(elapsed * PHOTO3D_VIDEO.fps);
            photo3dRenderVideoFrame(
              canvas,
              ctx,
              photo3dViewAt(frameIndex, totalFrames)
            );
            requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        });
        if (recorder.state !== 'inactive') recorder.stop();
        await stopped;
        stream.getTracks().forEach((track) => track.stop());
        if (recorderError) throw recorderError;
        return new Blob(chunks, { type: mimeType.split(';')[0] });
      }

      /* ---------- saving / sharing ---------- */
      async function photo3dSaveBlob(blob, fileName) {
        const bridge = window.Qinben3DAndroid;
        if (bridge && typeof bridge.beginLivePhotoExport === 'function') {
          let started = false;
          try {
            bridge.beginLivePhotoExport(fileName);
            started = true;
            const bytes = new Uint8Array(await blob.arrayBuffer());
            const chunkBytes = 192 * 1024;
            let chunkIndex = 0;
            for (let offset = 0; offset < bytes.length; offset += chunkBytes) {
              const part = bytes.subarray(offset, Math.min(bytes.length, offset + chunkBytes));
              let binary = '';
              for (let i = 0; i < part.length; i += 0x8000) {
                binary += String.fromCharCode.apply(
                  null,
                  part.subarray(i, Math.min(part.length, i + 0x8000))
                );
              }
              bridge.appendLivePhotoExport(btoa(binary));
              chunkIndex += 1;
              if ((chunkIndex & 3) === 0) await nextPaint();
            }
            const location = bridge.finishLivePhotoExport();
            started = false;
            PHOTO3D.lastSaved = { fileName, location };
            return { native: true, location };
          } catch (error) {
            if (started) {
              try { bridge.abortLivePhotoExport(); } catch (abortError) { /* ignore */ }
            }
            throw error;
          }
        }
        downloadPosterBlob(blob, fileName);
        PHOTO3D.lastSaved = null;
        return { native: false, location: fileName };
      }

      async function exportPhoto3DLivePhoto() {
        if (PHOTO3D.busy) return;
        if (!PHOTO3D.active) {
          showToast('请先开启 3D。', 'info');
          return;
        }
        if (!photo3dHasPhotos()) {
          showToast('请先上传母本或父本照片。', 'error');
          return;
        }
        const busyParents = ['mother', 'father'].some((key) => state.layers[key].busy);
        if (busyParents) {
          showToast('图片仍在处理，请稍候再导出。', 'info');
          return;
        }
        PHOTO3D.busy = true;
        els.exportBtn.disabled = true;
        els.exportBtn.classList.add('is-busy');
        photo3dEls.exportLabel.textContent = '正在准备 3D…';
        photo3dSyncOutputs();
        try {
          await photo3dPrepare('export');
          const avcConfig = await photo3dFindAvcConfig();
          let videoBlob = null;
          if (avcConfig) {
            photo3dEls.exportLabel.textContent = '正在生成 Live 图…';
            videoBlob = await photo3dEncodeWithWebCodecs(avcConfig);
          } else {
            const mimeType = photo3dFindMediaRecorderMime();
            if (!mimeType) {
              throw new Error('当前设备不能生成 H.264 视频，无法制作 Live 图；请更新 Android System WebView 或在支持 WebCodecs H.264 的浏览器中导出。');
            }
            photo3dEls.exportLabel.textContent = '正在录制 Live 图动态…';
            videoBlob = await photo3dRecordWithMediaRecorder(mimeType);
          }
          if (!videoBlob || videoBlob.size < 1024) throw new Error('生成的动态视频为空');
          photo3dEls.exportLabel.textContent = '正在封装 Live 图…';
          const blob = await photo3dBuildMotionPhotoJpeg(videoBlob);
          if (!blob || blob.size < 1024) throw new Error('生成的 Live 图为空');
          const fileName = `hzhb3d${getSystemDateTimeStamp()}.jpg`;
          photo3dEls.exportLabel.textContent = '正在保存 Live 图…';
          const saved = await photo3dSaveBlob(blob, fileName);
          PHOTO3D.lastSaved = { fileName, location: saved.location };
          photo3dSyncOutputs();
          if (saved.native) {
            showToast('Live 图已保存到系统相册，可在小红书发布时从相册选择。', 'success');
          } else {
            showToast(`已按「${fileName}」开始下载 Live 图。`, 'info');
          }
        } catch (error) {
          console.error(error);
          const message = error && error.message ? error.message : '浏览器无法生成 Live 图';
          showToast(`Live 图导出失败：${message}`, 'error');
        } finally {
          PHOTO3D.busy = false;
          els.exportBtn.disabled = false;
          els.exportBtn.classList.remove('is-busy');
          photo3dEls.exportLabel.textContent = '导出 Live 图（JPG）';
          photo3dSyncOutputs();
        }
      }

      /* ---------- events ---------- */
      function bindPhoto3DEvents() {
        if (!photo3dEls.launcher) return;
        photo3dSyncOutputs();
        photo3dEls.launcher.addEventListener('pointerdown', (event) => {
          event.stopPropagation();
        });
        photo3dEls.launcher.addEventListener('click', (event) => {
          event.preventDefault();
          event.stopPropagation();
          if (PHOTO3D.active) photo3dExit();
          else photo3dEnter();
        });
        if (photo3dEls.share) {
          photo3dEls.share.addEventListener('click', () => {
            const bridge = window.Qinben3DAndroid;
            if (!PHOTO3D.lastSaved || !bridge || typeof bridge.shareLastLivePhoto !== 'function') {
              showToast('请先导出 Live 图。', 'info');
              return;
            }
            try {
              bridge.shareLastLivePhoto();
            } catch (error) {
              showToast('无法调起系统分享面板，请到系统相册手动分享。', 'error');
            }
          });
        }
        els.exportBtn.addEventListener('click', (event) => {
          event.preventDefault();
          event.stopImmediatePropagation();
          if (PHOTO3D.active) exportPhoto3DLivePhoto();
        }, true);
        els.posterFrame.addEventListener('pointerdown', photo3dPointerDown);
        els.posterFrame.addEventListener('pointermove', photo3dPointerMove);
        els.posterFrame.addEventListener('pointerup', photo3dEndPointer);
        els.posterFrame.addEventListener('pointercancel', photo3dEndPointer);
        els.posterFrame.addEventListener('pointerleave', photo3dPointerLeave);
        window.addEventListener('keydown', (event) => {
          if (PHOTO3D.active && !PHOTO3D.busy && event.key === 'Escape') {
            event.preventDefault();
            photo3dExit();
          }
        }, true);
        document.addEventListener('visibilitychange', () => {
          if (document.hidden) {
            if (PHOTO3D.raf) cancelAnimationFrame(PHOTO3D.raf);
            PHOTO3D.raf = 0;
          } else if (PHOTO3D.active) {
            PHOTO3D.startedAt = performance.now() - (PHOTO3D.startedAt % (PHOTO3D_VIDEO.duration * 1000));
            photo3dScheduleLoop();
          }
        });
      }

      window.QinbenPosterHasContent = () => photo3dHasPhotos();
      bindPhoto3DEvents();

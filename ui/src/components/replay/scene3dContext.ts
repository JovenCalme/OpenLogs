/** Prefer the fast adapter without changing WebView flags for the entire app.
 * On machines without an accelerated context, try the default adapter without MSAA. */
export function sceneContext(canvas: HTMLCanvasElement) {
  const accelerated = canvas.getContext('webgl2', {
    alpha: false, antialias: true, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: true,
  });
  return accelerated ?? canvas.getContext('webgl2', { alpha: false, antialias: false });
}

export function rendererName(gl: WebGL2RenderingContext): string {
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  return String(gl.getParameter(info?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER) || 'WebGL 2');
}

/** Never block the main thread on a busy GPU. Keep at most two submitted
 * frames so stale camera input cannot build a long queue behind a slow draw. */
export function gpuFrameQueue(gl: WebGL2RenderingContext) {
  const pending: WebGLSync[] = [];
  let disabled = false;
  let stalledSince: number | undefined;
  function dispose() {
    for (const sync of pending) gl.deleteSync(sync);
    pending.length = 0;
    disabled = true;
  }
  return {
    busy() {
      if (pending.length < 2) return false;
      const status = gl.clientWaitSync(pending[0], 0, 0);
      if (status === gl.TIMEOUT_EXPIRED) {
        const now = performance.now();
        stalledSince ??= now;
        // A driver that never signals must not permanently freeze the replay.
        if (now - stalledSince < 500) return true;
        dispose();
        return false;
      }
      stalledSince = undefined;
      if (status === gl.WAIT_FAILED) dispose();
      else gl.deleteSync(pending.shift()!);
      return false;
    },
    submitted() {
      if (disabled) return;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (sync) pending.push(sync);
      else dispose();
    },
    dispose,
  };
}

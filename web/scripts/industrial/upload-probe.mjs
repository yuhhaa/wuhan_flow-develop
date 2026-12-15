/** Instrument just the next first draw. Use in a diagnostic context outside the playback benchmark. */
export function traceFirstUpload() {
  const renderer = window.siteRenderer.deref();
  const gl = renderer.getContext();
  const render = renderer.render;
  const record = window.factoryUpload = {calls: []};
  renderer.render = function(scene, camera) {
    const group = scene.getObjectByName('/geo/industrial-d1/factories.glb');
    if (!group?.userData.firstFrame) return render.call(this, scene, camera);
    renderer.render = render;
    const methods = new Map();
    record.start = performance.now();
    for (const name of ['bufferData','bufferSubData','texStorage2D','texImage2D','texSubImage2D']) {
      const original = gl[name];
      methods.set(name, original);
      gl[name] = function(...args) {
        const begin = performance.now();
        const result = original.apply(this,args);
        const bytes = name === 'bufferData' ? (args[1]?.byteLength ?? args[1]) : name === 'bufferSubData' ? args[2]?.byteLength : undefined;
        record.calls.push({name,begin,end:performance.now(),bytes, ...(name==='texStorage2D'?{levels:args[1],format:args[2],width:args[3],height:args[4]}:{})});
        return result;
      };
    }
    try {
      return render.call(this,scene,camera);
    } finally {
      for (const [name,original] of methods) gl[name] = original;
      record.submitted = performance.now();
      const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
      if (!fence) { record.error='No GPU fence'; }
      else {
      gl.flush();
      const poll = () => {
        const status = gl.clientWaitSync(fence,0,0);
        if (status === gl.TIMEOUT_EXPIRED && performance.now()-record.submitted < 10000) {setTimeout(poll,1);return;}
        if(status===gl.WAIT_FAILED || status===gl.TIMEOUT_EXPIRED) record.error='Fence failed or expired';
        else record.gpuCompletionUpperBound = performance.now();
        gl.deleteSync(fence);
      };
      setTimeout(poll,0);
      }
    }
  };
}

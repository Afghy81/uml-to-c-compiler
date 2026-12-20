'use strict';
const buildUI = (() => {
    const el = id => document.getElementById(id);
    let revision = 0, files = {}, buildId = null, job = null, busy = false, stopping = false, ready = false;
    let source = null, scenarios = [];
    const controls = () => {
        const enabled = ready && !busy && !!files['main.c'];
        el('compileBtn').disabled = !enabled;
        el('buildRunBtn').disabled = !enabled;
        el('runBtn').disabled = !enabled || !buildId;
        el('stopBtn').disabled = !busy || !job || stopping;
    };
    async function api(path, data) {
        const response = await fetch('/api/'+path, data === undefined ? {} : {
            method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(data)
        });
        if (!response.ok) throw Error((await response.text()).slice(0,1000));
        return response.json();
    }
    function invalidate(message) {
        revision++;
        files = {};
        source = null;
        el('scenario').disabled = true;
        el('arguments').disabled = true;
        buildId = null;
        el('translationLog').textContent = message;
        el('buildLog').textContent = '';
        el('programLog').textContent = '';
        generatedFiles = {};
        populateFileSelect();
        displayCurrentFile();
        controls();
    }
    function applyScenario() {
        if (!source) return;
        const base = source;
        invalidate('Skenario berubah');
        source = base;
        el('scenario').disabled = false;
        el('arguments').disabled = scenarios[el('scenario').selectedIndex].kind === 'init';
        try {
            const main = scenarioMain(base['main.c'], scenarios[el('scenario').selectedIndex], el('arguments').value);
            files = {...base, 'main.c':main};
            generatedFiles = files;
            populateFileSelect();
            displayCurrentFile();
            el('translationLog').textContent = Object.keys(files).length+' berkas C tersedia · revisi '+revision;
        } catch (e) { el('translationLog').textContent = e.message; }
        controls();
    }
    function publish(result) {
        invalidate(result.error || 'Transpilasi');
        if (!result.success) return;
        scenarios = modelScenarios(result.model);
        el('scenario').replaceChildren(...scenarios.map((s,i) => new Option(s.label,String(i))));
        el('arguments').value = '';
        el('arguments').disabled = true;
        source = result.files;
        applyScenario();
    }
    el('scenario').onchange = () => {
        const s = scenarios[el('scenario').selectedIndex];
        el('arguments').disabled = s.kind === 'init';
        el('arguments').value = scenarioArguments(s);
        applyScenario();
    };
    el('arguments').oninput = applyScenario;
    async function execute(mode) {
        if (busy || !ready || !files['main.c']) return;
        const expected = revision;
        busy = true;
        controls();
        try {
            for (const phase of mode === 'both' ? ['build','run'] : [mode]) {
                const log = el(phase === 'build' ? 'buildLog' : 'programLog');
                log.textContent = phase === 'build' ? 'Mengompilasi…' : 'Menjalankan…';
                if (phase === 'build') buildId = null;
                const started = await api(phase, phase === 'build' ? {files,revision} : {buildId});
                job = started.jobId;
                controls();
                let result;
                do {
                    result = await api('jobs/'+encodeURIComponent(job));
                    if (['running','queued','pending'].includes(result.status)) await new Promise(resolve=>setTimeout(resolve,150));
                    else break;
                } while (true);
                if (revision !== expected) break;
                log.textContent = [...(result.steps || []).map(s=>typeof s === 'string' ? s : s.command+' (exit '+s.exitCode+', '+s.durationMs+' ms)'),
                    result.stdout || (phase === 'run' ? 'Tidak ada keluaran' : ''),result.stderr, result.message, result.stdoutTruncated || result.stderrTruncated ? '[Keluaran dipotong]' : '',
                    [result.phase,result.status,'exit '+(result.exitCode ?? '—'),(result.durationMs ?? '—')+' ms'].join(' · ')].filter(Boolean).join('\n');
                job = null;
                if (result.status !== 'success' || stopping) break;
                if (phase === 'build') buildId = result.buildId;
            }
        } catch (e) { if (expected === revision) el(mode === 'run' ? 'programLog' : 'buildLog').textContent = e.message; }
        finally { job = null; busy = false; stopping = false; controls(); }
    }
    el('stopBtn').onclick = async () => {
        if (!job) return;
        stopping = true; controls();
        try { await api('jobs/'+encodeURIComponent(job)+'/stop',{}); }
        catch(e) { el('buildLog').textContent = e.message; }
    };
    el('compileBtn').onclick = () => execute('build');
    el('buildRunBtn').onclick = () => execute('both');
    el('runBtn').onclick = () => execute('run');
    controls();
    api('toolchain').then(info => {
        ready = info.available;
        el('toolchain').textContent = ready ? [info.compiler,info.target].join(' · ') : info.reason;
        controls();
    }).catch(() => { el('toolchain').textContent = 'Untuk build dan run, jalankan python web/server.py'; });
    return {invalidate,publish};
})();

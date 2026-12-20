import {readFile, writeFile} from 'node:fs/promises';
import {createToolchain, CLANG_DRIVER_DEFAULT_ARGS, compilerDiagnostics} from '@live-codes/clang-wasm/toolchain';
import {executeBrowserClangArtifact} from '@wasm-idle/llvm-core/clang';

const [mode,artifactPath] = process.argv.slice(2);
const chunks = [];
for await (const part of process.stdin) chunks.push(part);
const input = Buffer.concat(chunks);

async function build() {
    const files = JSON.parse(input);
    const tool = await createToolchain();
    const objects = [];
    const {runtime} = tool;
    runtime.memoryLimit = 64 * 1024 * 1024;
    async function stage(label, code, operation) {
        const start = Date.now();
        const {raw,error} = await tool.captureCompilerOutput(operation);
        console.log(label + ' (' + (Date.now()-start) + ' ms)');
        for (const line of compilerDiagnostics(raw)) console.error(line);
        if (error) { process.exitCode = code; throw error; }
    }
    try {
        for (const [name,source] of Object.entries(files)) {
            if (name.endsWith('.h')) tool.addFile(name,source);
        }
        for (const [name,source] of Object.entries(files)) {
            if (!name.endsWith('.c')) continue;
            const obj = name.slice(0,-2)+'.o';
            await stage('clang -std=c99 -Wall -Wextra -I. -c '+name,1,()=>runtime.compile({
                input:name, code:source, obj, language:'C', opt:'0',
                compileArgs:[...CLANG_DRIVER_DEFAULT_ARGS,'-std=c99','-Wall','-Wextra','-I.']
            }));
            objects.push(obj);
        }
        await stage('wasm-ld '+objects.join(' '),2,()=>runtime.link(objects,'program.wasm','none','C'));
        const bytes = runtime.memfs.getFileContents('program.wasm');
        if (bytes.byteLength > 4*1024*1024) throw Error('Artefak melebihi 4 MiB');
        await writeFile(artifactPath,bytes);
    } finally { tool.dispose(); }
}
try {
    if (mode === 'build') await build();
    else if (mode === 'run') {
        const bytes = await readFile(artifactPath);
        let stdin = input;
        const {exitCode} = await executeBrowserClangArtifact({bytes,format:'wasi-core-wasm',target:'wasm32-wasi',fileName:'program.wasm'}, {
            maxWasmMemoryBytes:64 * 1024 * 1024,
            stdin:()=>{ const chunk=stdin; stdin=null; return chunk?.length ? chunk : null; },
            stdout:chunk=>process.stdout.write(chunk), stderr:chunk=>process.stderr.write(chunk)
        });
        process.exitCode = exitCode;
    } else throw Error('Mode worker tidak valid');
} catch(e) { console.error(e.message); process.exitCode ||= 1; }

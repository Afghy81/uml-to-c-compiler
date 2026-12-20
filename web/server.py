"""Loopback web workspace. All user-supplied C runs in disposable Linux containers."""
import argparse
import hashlib
import io
import json
import mimetypes
import re
import secrets
import shutil
import subprocess
import tarfile
import tempfile
import threading
import time
import zipfile
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

WEB = Path(__file__).resolve().parent
RUNTIME = WEB.parent / "runtime_c"
IMAGE = "gcc:14-bookworm"
MAX_BODY = 2 * 1024 * 1024
MAX_LOG = 256 * 1024
TTL = 600
WASM_BUILD_TIMEOUT = 60
GUARD = threading.RLock()
JOBS = {}
SESSIONS = {}
LATEST = {}
DOCKER = shutil.which("docker")
READY = {"available": False, "compiler": "", "target": "", "reason": "Memeriksa toolchain"}
STATIC = {".html", ".js", ".css", ".json", ".svg", ".ico"}

def token():
    return secrets.token_hex(16)

def manifest(value):
    if not isinstance(value, dict) or not 1 <= len(value) <= 256:
        raise ValueError("Manifest harus berisi 1–256 berkas C atau header")
    result = {}
    for name, content in value.items():
        if not re.fullmatch(r"[A-Za-z_][A-Za-z_0-9]{0,95}\.[ch]", name):
            raise ValueError(f"Nama berkas tidak valid: {name[:100]}")
        if name.split(".")[0].upper() in {"CON","PRN","NUL","AUX",*(f"COM{i}" for i in range(10)),*(f"LPT{i}" for i in range(10))}:
            raise ValueError("Nama berkas dicadangkan")
        if name.lower() in {n.lower() for n in result}:
            raise ValueError("Nama berkas duplikat")
        if not isinstance(content, str) or "\0" in content:
            raise ValueError("Isi berkas harus berupa teks")
        result[name] = content.encode("utf-8")
    if "main.c" not in result:
        raise ValueError("main.c diperlukan")
    for name in ("uml_types.h","uml_port.h","uml_pool.h","uml_event_queue.h"):
        result["runtime_c/" + name] = (RUNTIME / name).read_bytes()
    return result

def fingerprint(files):
    digest = hashlib.sha256()
    for name, content in sorted(files.items()):
        digest.update(name.encode() + b"\0" + len(content).to_bytes(8,"big") + content)
    return digest.hexdigest()

def project_zip(files):
    output = io.BytesIO()
    units = sorted(n for n in files if n.endswith(".c"))
    with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, content in files.items():
            archive.writestr(name, content)
        archive.writestr("BUILD.txt", "gcc -std=c99 -Wall -Wextra -I. " + " ".join(units) +
                         " -o program\nLinux: ./program\nWindows PowerShell: .\\program.exe\n")
    return output.getvalue()

def source_tar(files):
    output = io.BytesIO()
    with tarfile.open(fileobj=output, mode="w") as archive:
        for name, content in files.items():
            entry = tarfile.TarInfo(name)
            entry.size = len(content)
            archive.addfile(entry, io.BytesIO(content))
    return output.getvalue()

def confinement():
    return ["--network=none","--read-only","--cap-drop=ALL","--security-opt=no-new-privileges",
            "--user=65534:65534","--pids-limit=64","--memory=256m","--memory-swap=256m",
            "--cpus=1","--tmpfs","/tmp:rw,exec,nosuid,nodev,size=64m,mode=1777",
            "--workdir=/tmp","--log-driver=none"]

NODE = shutil.which("node")
WASM = WEB / "wasm-worker.mjs"

def wasm_command(mode, path):
    return [NODE, "--max-old-space-size=320", str(WASM), mode, str(path)]

def wasm_build(job, files):
    with tempfile.TemporaryDirectory() as temp:
        path = Path(temp) / "program.wasm"
        payload = json.dumps({name:data.decode("utf8") for name,data in files.items()}).encode()
        try:
            job.command(wasm_command("build",path),"Clang C99 + wasm-ld","compile",time.monotonic()+WASM_BUILD_TIMEOUT,payload)
        except ValueError:
            if job.data["exitCode"] == 2:
                job.data["phase"] = "link"
            raise
        job.artifact = path.read_bytes()
        job.data.update(buildId=job.id,phase="link")

def wasm_run(job, artifact, stdin):
    with tempfile.TemporaryDirectory() as temp:
        path = Path(temp) / "program.wasm"
        path.write_bytes(artifact)
        job.command(wasm_command("run",path),"program.wasm","run",time.monotonic()+5,stdin)

def inspect_toolchain():
    if NODE and (WEB / "node_modules/@live-codes/clang-wasm/package.json").is_file():
        info = dict(available=True,compiler="Clang WebAssembly",target="wasm32-wasi",reason="")
        try:
            probe = Job("probe",0,"","compile")
            wasm_build(probe, {"main.c":b"int main(void){return 0;}"})
            wasm_run(probe, probe.artifact,b"")
            return info
        except (OSError,ValueError,TimeoutError) as exc:
            info.update(available=False,reason=probe.data["stderr"] or str(exc))
            if not DOCKER:
                return info
    if not DOCKER:
        return dict(available=False,compiler="",target="",reason="Jalankan npm ci --prefix web lalu mulai ulang layanan.")
    return inspect_docker()

def inspect_docker():
    if not DOCKER:
        return dict(available=False, compiler="", target="", reason="Pasang Docker dengan Linux containers dan jalankan docker pull "+IMAGE)
    # Verify the actual compiler, linker, runtime, and constraints before enabling the UI.
    name = "uml-probe-" + token()
    try:
        check = subprocess.run([DOCKER,"run","--rm","--name",name,"--pull=never",*confinement(),IMAGE,
                                "sh","-ec",'gcc --version; gcc -dumpmachine; printf "int main(void){return 0;}" | gcc -x c - -o /tmp/check; /tmp/check'],
                               capture_output=True,timeout=15)
        if check.returncode:
            raise ValueError(check.stderr.decode(errors="replace")[:1000])
        lines = check.stdout.decode().splitlines()
        return dict(available=True,compiler=lines[0],target=lines[-1],reason="")
    except (OSError, ValueError, subprocess.TimeoutExpired) as exc:
        return dict(available=False,compiler="",target="",reason=f"Periksa Docker dan image {IMAGE}. {exc}")
    finally:
        remove_container(name)

def remove_container(name):
    if DOCKER:
        try:
            subprocess.run([DOCKER,"rm","-f",name], capture_output=True,timeout=8)
        except (OSError, subprocess.TimeoutExpired):
            pass

class Job:
    def __init__(self, owner, revision, snapshot, phase):
        self.id = token()
        self.owner = owner
        self.stop = threading.Event()
        self.started = time.monotonic()
        self.data = dict(jobId=self.id,revision=revision,snapshot=snapshot,status="running",
                         compiler=READY["compiler"],target=READY["target"],
                         phase=phase,stdout="",stderr="",exitCode=None,durationMs=0,steps=[])

    def command(self, args, label, phase, deadline, payload=b""):
        self.data["phase"] = phase
        started = time.monotonic()
        if self.stop.is_set():
            raise InterruptedError
        proc = subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        streams = [bytearray(), bytearray()]
        truncated = [False,False]

        def read(pipe, index):
            with pipe:
                while chunk := pipe.read(8192):
                    room = MAX_LOG - len(streams[index])
                    streams[index].extend(chunk[:room])
                    if len(chunk)>room:
                        truncated[index] = True

        def write():
            try:
                with proc.stdin:
                    proc.stdin.write(payload)
            except OSError:
                pass

        threads = [threading.Thread(target=read,args=(pipe,i),daemon=True)
                   for i,pipe in enumerate([proc.stdout,proc.stderr])]
        threads.append(threading.Thread(target=write,daemon=True))
        for thread in threads:
            thread.start()
        failure = None
        while proc.poll() is None:
            if self.stop.wait(.04) or time.monotonic() >= deadline:
                failure = InterruptedError if self.stop.is_set() else TimeoutError
                proc.kill()
                break
        code = proc.wait()
        for thread in threads:
            thread.join()
        out, err = [buf.decode("utf8","replace") + ("\n[output dipotong]" if cut else "")
                    for buf,cut in zip(streams,truncated)]
        with GUARD:
            self.data["stdoutTruncated"] = self.data.get("stdoutTruncated", False) or truncated[0] or len(self.data["stdout"]+out)>MAX_LOG
            self.data["stderrTruncated"] = self.data.get("stderrTruncated", False) or truncated[1] or len(self.data["stderr"]+err)>MAX_LOG
            self.data.update(exitCode=code,stdout=(self.data["stdout"]+out)[:MAX_LOG],
                             stderr=(self.data["stderr"]+err)[:MAX_LOG])
            self.data["steps"].append(dict(command=label,phase=phase,exitCode=code,
                                           durationMs=int((time.monotonic()-started)*1000)))
        if failure:
            raise failure()
        if code:
            raise ValueError(f"{phase} selesai dengan exit code {code}")
        return out

def build(job, files):
    name = "uml-build-"+job.id
    deadline = time.monotonic()+30
    try:
        job.command([DOCKER,"run","-d","--pull=never","--name",name,*confinement(),IMAGE,"sleep","60"],
                    "Siapkan worker","setup",deadline)
        base = [DOCKER,"exec","-i",name]
        job.command([*base,"tar","xf","-"],"Salin snapshot","setup",deadline,source_tar(files))
        objects = []
        for unit in sorted(n for n in files if n.endswith(".c")):
            obj = unit[:-2]+".o"
            args = ["gcc","-std=c99","-Wall","-Wextra","-I.","-c",unit,"-o",obj]
            job.command(base+args," ".join(args),"compile",deadline)
            objects.append(obj)
        args = ["gcc",*objects,"-o","program"]
        job.command(base+args," ".join(args),"link",deadline)
        # Keep only the executable as bytes. Run uses a fresh sandbox, including for retries.
        # Read through a bounded stream to avoid a host filesystem mount or docker cp traversal.
        size = int(job.command(base+["stat","-c","%s","program"],"Periksa artefak","link",deadline).strip())
        if not 0 < size <= 4*1024*1024:
            raise ValueError("Executable melebihi batas 4 MiB")
        artifact = subprocess.run(base+["cat","program"],capture_output=True,check=True,
                                  timeout=max(.1,deadline-time.monotonic())).stdout
        if len(artifact)!=size or not artifact.startswith(b"\x7fELF"):
            raise ValueError("Executable tidak valid")
        with GUARD:
            if job.stop.is_set():
                raise InterruptedError
            job.artifact = artifact
            job.data["buildId"] = job.id
    finally:
        remove_container(name)

def run_artifact(job, artifact, stdin):
    name = "uml-run-"+job.id
    try:
        deadline = time.monotonic()+15
        job.command([DOCKER,"run","-d","--pull=never","--name",name,*confinement(),IMAGE,"sleep","30"],
                    "Siapkan worker","setup",deadline)
        base = [DOCKER,"exec","-i",name]
        job.command(base+["tar","xf","-"],"Salin executable","setup",deadline,source_tar({"program":artifact}))
        job.command(base+["chmod","500","program"],"Siapkan executable","setup",deadline)
        job.data.update(stdout="",stderr="",exitCode=None)
        job.command(base+["./program"],"./program","run",time.monotonic()+5,stdin)
    finally:
        remove_container(name)

def work(job, fn, *args):
    status = "error"
    try:
        fn(job,*args)
        status = "success"
    except InterruptedError:
        status = "cancelled"
    except (TimeoutError,subprocess.TimeoutExpired):
        status = "timeout"
    except (OSError,ValueError,subprocess.SubprocessError) as exc:
        job.data["message"] = str(exc)
        status = "error"
    finally:
        with GUARD:
            job.data["status"] = "cancelled" if job.stop.is_set() else status
            job.data["durationMs"] = int((time.monotonic()-job.started)*1000)

def cleanup():
    now = time.monotonic()
    with GUARD:
        for key,j in list(JOBS.items()):
            if now-j.started>TTL and j.data["status"]!="running":
                del JOBS[key]
        for sid,when in list(SESSIONS.items()):
            if now-when>TTL*2:
                del SESSIONS[sid]
                LATEST.pop(sid,None)

def unique_keys(pairs):
    obj = {}
    for k,v in pairs:
        if k in obj:
            raise ValueError("Duplicate JSON key")
        obj[k] = v
    return obj

class Handler(BaseHTTPRequestHandler):
    def respond(self, code, body, content_type="application/json"):
        if content_type=="application/json":
            body = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type",content_type)
        self.send_header("Content-Length",str(len(body)))
        self.send_header("Cache-Control","no-store")
        self.send_header("X-Content-Type-Options","nosniff")
        if getattr(self,"new_session",False):
            self.send_header("Set-Cookie",f"uml_session={self.sid}; HttpOnly; SameSite=Strict; Path=/")
        self.end_headers()
        self.wfile.write(body)

    def identify(self):
        host = self.headers.get("Host","")
        if host not in {f"127.0.0.1:{self.server.server_port}",f"localhost:{self.server.server_port}"}:
            raise PermissionError("Host tidak sesuai")
        origin = self.headers.get("Origin")
        if origin and origin != "http://"+host:
            raise PermissionError("Origin tidak sesuai")
        cookie = SimpleCookie(self.headers.get("Cookie",""))
        sid = cookie["uml_session"].value if "uml_session" in cookie else None
        cleanup()
        with GUARD:
            self.new_session = sid not in SESSIONS
            if self.new_session and self.command=="POST":
                raise PermissionError("Sesi tidak ditemukan. Muat ulang halaman.")
            self.sid = token() if self.new_session else sid
            SESSIONS[self.sid] = time.monotonic()

    def get_job(self,key):
        with GUARD:
            job = JOBS.get(key)
            if not job or job.owner!=self.sid:
                raise KeyError("Job tidak ditemukan atau kedaluwarsa")
            return job

    def handle_request(self):
        self.identify()
        path = urlsplit(self.path).path
        if self.command=="GET":
            if path=="/api/toolchain":
                return self.respond(200,READY)
            if path.startswith("/api/jobs/"):
                with GUARD:
                    return self.respond(200,self.get_job(path.split("/")[-1]).data)
            file = (WEB / (path.lstrip("/") or "index.html")).resolve()
            if not file.is_relative_to(WEB) or file.suffix.lower() not in STATIC or not file.is_file():
                raise KeyError("File tidak ditemukan")
            return self.respond(200,file.read_bytes(),mimetypes.guess_type(file.name)[0] or "application/octet-stream")
        if self.headers.get_content_type()!="application/json":
            raise ValueError("JSON diperlukan")
        size = int(self.headers.get("Content-Length","0"))
        if not 0<size<=MAX_BODY:
            raise ValueError("Ukuran request tidak valid")
        data = json.loads(self.rfile.read(size),object_pairs_hook=unique_keys)
        if not isinstance(data,dict):
            raise ValueError("JSON object diperlukan")
        if path=="/api/download":
            return self.respond(200,project_zip(manifest(data.get("files"))),"application/zip")
        stop_path = re.fullmatch(r"/api/jobs/([a-f0-9]{32})/stop",path)
        if stop_path:
            j = self.get_job(stop_path[1])
            j.stop.set()
            return self.respond(200,{"jobId":j.id,"status":j.data["status"]})
        if path not in {"/api/build","/api/run"}:
            raise KeyError("Endpoint tidak ditemukan")
        if not READY["available"]:
            return self.respond(503,{"error":READY["reason"]})
        with GUARD:
            active = [j for j in JOBS.values() if j.data["status"]=="running"]
            if any(j.owner==self.sid for j in active) or len(active)>=4 or len(JOBS)>=64:
                return self.respond(429,{"error":"Worker sibuk. Coba lagi nanti."})
            if path=="/api/build":
                files = manifest(data.get("files"))
                job = Job(self.sid,data.get("revision"),fingerprint(files),"compile")
                LATEST[self.sid] = job.id
                fn,args = (wasm_build if READY["target"]=="wasm32-wasi" else build),(files,)
            else:
                prev = self.get_job(data.get("buildId"))
                if LATEST.get(self.sid)!=prev.id or prev.data["status"]!="success" or not hasattr(prev,"artifact"):
                    raise ValueError("Build kedaluwarsa atau belum berhasil")
                if data.get("snapshot",prev.data["snapshot"])!=prev.data["snapshot"]:
                    raise ValueError("Snapshot berbeda")
                stdin = data.get("stdin","")
                if not isinstance(stdin,str) or len(stdin.encode())>65536:
                    raise ValueError("stdin melebihi batas")
                job = Job(self.sid,prev.data["revision"],prev.data["snapshot"],"run")
                fn,args = (wasm_run if READY["target"]=="wasm32-wasi" else run_artifact),(prev.artifact,stdin.encode())
            JOBS[job.id] = job
            threading.Thread(target=work,args=(job,fn,*args),daemon=True).start()
        self.respond(202,{"jobId":job.id,"snapshot":job.data["snapshot"]})

    def dispatch(self):
        try:
            self.handle_request()
        except PermissionError as exc:
            self.respond(403,{"error":str(exc)})
        except KeyError as exc:
            self.respond(404,{"error":str(exc)})
        except (ValueError,TypeError,UnicodeError) as exc:
            self.respond(400,{"error":str(exc)})

    do_GET = do_POST = dispatch

if __name__=="__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port",type=int,default=8000)
    args = parser.parse_args()
    READY = inspect_toolchain()
    print(READY["compiler"] or READY["reason"],flush=True)
    http = ThreadingHTTPServer(("127.0.0.1",args.port),Handler)
    print(f"http://127.0.0.1:{http.server_port}",flush=True)
    http.serve_forever()

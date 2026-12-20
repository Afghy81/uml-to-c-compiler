"""Run from root: python -B -m unittest discover -s web -p test_server.py -v."""
import http.cookiejar
import io
import json
import shutil
import subprocess
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
import zipfile
from pathlib import Path
from unittest.mock import patch

import server

HELLO = {"main.c":'#include "runtime_c/uml_types.h"\n#include <stdio.h>\nint main(void){printf("%d\\n",(int)((uml_integer_t)2+3));return 0;}\n'}

class ServiceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        server.READY = server.inspect_toolchain()
        cls.http = server.ThreadingHTTPServer(("127.0.0.1",0),server.Handler)
        threading.Thread(target=cls.http.serve_forever,daemon=True).start()
        cls.url = "http://127.0.0.1:"+str(cls.http.server_port)

    @classmethod
    def tearDownClass(cls):
        cls.http.shutdown()
        cls.http.server_close()

    def setUp(self):
        self.browser = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
        self.request("/api/toolchain")

    def request(self,path,data=None,origin=None):
        req = urllib.request.Request(self.url+path,None if data is None else json.dumps(data).encode(),
                                     {"Content-Type":"application/json","Origin":origin or self.url})
        try:
            with self.browser.open(req,timeout=8) as r:
                body = r.read()
                return r.status, json.loads(body) if r.headers.get_content_type()=="application/json" else body
        except urllib.error.HTTPError as e:
            return e.code,json.loads(e.read())

    def test_manifest_and_origin(self):
        for invalid in ("../main.c","CON.c","a/b.c","main.obj","main.c.cmd"):
            status,_ = self.request("/api/download",{"files":{**HELLO,invalid:""}})
            self.assertEqual(status,400)
        self.assertEqual(self.request("/api/download",{"files":HELLO},origin="null")[0],403)
        self.assertEqual(self.request("/api/jobs/deadbeef")[0],404)

    def test_missing_isolation(self):
        with patch.object(server,"READY",{"available":False,"reason":"isolasi tidak tersedia"}):
            self.assertEqual(self.request("/api/build",{"files":HELLO})[0],503)

    @unittest.skipUnless(shutil.which("gcc"),"GCC lokal diperlukan untuk membangun fixture ZIP")
    def test_download_and_rebuild(self):
        code,blob = self.request("/api/download",{"files":HELLO})
        self.assertEqual(code,200)
        with tempfile.TemporaryDirectory() as d:
            with zipfile.ZipFile(io.BytesIO(blob)) as archive:
                self.assertEqual(archive.read("main.c"),HELLO["main.c"].encode())
                archive.extractall(d)
            exe = str(Path(d)/"demo.exe")
            subprocess.run(["gcc","-std=c99","-I.","main.c","-o",exe],cwd=d,check=True,timeout=20)
            actual = subprocess.run([exe],cwd=d,capture_output=True,check=True,timeout=4)
            self.assertEqual(actual.stdout.decode().strip(),"5")

    def poll(self,key):
        end = time.monotonic()+60
        while time.monotonic()<end:
            code,job = self.request("/api/jobs/"+key)
            self.assertEqual(code,200)
            if job["status"]!="running":
                return job
            time.sleep(.08)
        self.fail("Job stuck")

    def build(self,files):
        code,started = self.request("/api/build",{"files":files,"revision":1})
        self.assertEqual(code,202,started)
        return self.poll(started["jobId"])

    def test_worker(self):
        if not server.READY["available"]:
            self.skipTest(server.READY["reason"])
        job = self.build(HELLO)
        self.assertEqual(job["status"],"success",job)
        code,res = self.request("/api/run",{"buildId":job["buildId"],"snapshot":job["snapshot"]})
        self.assertEqual(code,202,res)
        ran = self.poll(res["jobId"])
        self.assertEqual((ran["status"],ran["stdout"].strip(),ran["exitCode"]),("success","5",0))
        for expected,source in [("compile","int main( {"),("link","void f(void);int main(void){f();}")]:
            failed = self.build({"main.c":source})
            self.assertEqual((failed["phase"],failed["status"]),(expected,"error"),failed)
            self.assertNotIn("buildId",failed)
        self.assertEqual(self.request("/api/run",{"buildId":job["buildId"]})[0],400)

    def test_worker_limits(self):
        if not server.READY["available"]:
            self.skipTest(server.READY["reason"])
        cases = [
            ('#include <stdio.h>\nint main(void){puts("out"); fputs("err",stderr); return 7;}','error'),
            ('int main(void){for(;;){}}','timeout'),
            ('#include <stdio.h>\nint main(void){for(int i=0;i<400000;i++)putchar(65);}','success'),
            ('int main(void){for(;;){}}','cancelled')]
        for source,expected in cases:
            built = self.build({"main.c":source})
            self.assertEqual(built["status"],"success",built)
            code,started = self.request("/api/run",{"buildId":built["buildId"]})
            self.assertEqual(code,202,started)
            if expected=="cancelled":
                self.request("/api/jobs/"+started["jobId"]+"/stop",{})
            job = self.poll(started["jobId"])
            self.assertEqual(job["status"],expected,job)
            if expected=="error":
                self.assertEqual((job["exitCode"],job["stdout"].strip(),job["stderr"]),(7,"out","err"))
            if expected=="success":
                self.assertTrue(job["stdoutTruncated"])

// Exercise the normal editor and selector in a fresh headless Chromium profile.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {spawn} = require('node:child_process');
const {pathToFileURL} = require('node:url');
const {once}= require('node:events');
const {setTimeout:delay}=require('node:timers/promises');

async function run() {
    const executable=[process.env.CHROMIUM, 'C:/Program Files/Google/Chrome/Application/chrome.exe',
        'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(x=>x && fs.existsSync(x));
    if (!executable) throw Error('Set CHROMIUM to a Chromium executable.');
    const profile=fs.mkdtempSync(path.join(os.tmpdir(),'uml-diagram-'));
    const browser=spawn(executable,['--headless=new','--disable-gpu','--no-first-run','--remote-debugging-port=0',
        '--user-data-dir='+profile,'--window-size=1500,960','about:blank'],{windowsHide:true,stdio:'ignore'});
    let ws,server;
    try {
        const portFile=path.join(profile,'DevToolsActivePort');
        for(let i=0;i<200 && !fs.existsSync(portFile);i++) await delay(100);
        const port=fs.readFileSync(portFile,'utf8').split('\n')[0];
        const pages=await(await fetch('http://127.0.0.1:'+port+'/json/list')).json();
        ws=new WebSocket(pages.find(page=>page.type==='page').webSocketDebuggerUrl);
        await once(ws,'open');
        const pending=new Map();let serial=0;
        ws.addEventListener('message',event=>{
            const message=JSON.parse(event.data);
            if(pending.has(message.id)){pending.get(message.id)(message);pending.delete(message.id);}
        });
        async function command(method,params={}) {
            const id=++serial;
            const result=new Promise(resolve=>pending.set(id,resolve));
            ws.send(JSON.stringify({id,method,params}));
            const message=await result;
            if(message.error) throw Error(message.error.message);
            return message.result;
        }
        async function evaluate(expression) {
            const reply=await command('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
            if(reply.exceptionDetails) throw Error(reply.exceptionDetails.exception?.description || reply.exceptionDetails.text);
            return reply.result.value;
        }
        let url=process.env.WEB_URL;
        if(!url) {
            server=spawn('python',['-B',path.join(__dirname,'server.py'),'--port','0'],{windowsHide:true,stdio:['ignore','pipe','ignore']});
            url=await new Promise((resolve,reject)=>{
                let output='';
                const timeout=setTimeout(()=>reject(Error('Server startup timeout')),30000);
                server.stdout.on('data',chunk=>{
                    output+=chunk;
                    const match=output.match(/http:\/\/127\.0\.0\.1:\d+/);
                    if(match){clearTimeout(timeout);resolve(match[0]);}
                });
                server.once('error',reject);
            });
        }
        await command('Page.navigate',{url});
        for(let i=0;i<100 && !await evaluate('typeof syncCanonicalState === "function" && !!document.querySelector("#diagramClassSelect")');i++) await delay(100);
        const fixture=JSON.parse(fs.readFileSync(path.join(__dirname,'../examples/door_model.json')));
        fixture.classes[0].class_id=0;
        fixture.classes.push({...JSON.parse(JSON.stringify(fixture.classes[0])),class_id:2,name:'Gate'});
        fixture.classes.push({name:'Sensor',is_active:false,attributes:[]});
        await evaluate(`jsonEditor.value=${JSON.stringify(JSON.stringify(fixture))};jsonEditor.dispatchEvent(new Event('input'))`);
        await delay(700);
        await evaluate('subViewStateBtn.click()');
        await delay(100);
        assert.equal(await evaluate('stmTabClassName.textContent'),'Door');
        assert.equal(await evaluate('stateDiagramCanvas.querySelectorAll(".drawio-state-node").length'),3);
        assert.equal(await evaluate('stateDiagramCanvas.querySelectorAll(".uml-state-transition").length'),4);
        for(const [id,name] of [['0','Door'],['2','Gate'],['Sensor','Sensor']]) {
            await evaluate(`diagramClassSelect.value=${JSON.stringify(id)};diagramClassSelect.dispatchEvent(new Event('change'))`);
            assert.equal(await evaluate('stmTabClassName.textContent'),name);
            if(name==='Sensor') { assert.equal(await evaluate('!!stateDiagramCanvas.querySelector("svg")'),false);continue; }
            assert.equal(await evaluate('stateDiagramCanvas.querySelector("[data-from=__init__]").dataset.to'),'Closed');
            assert.equal(await evaluate('window.lastVerificationReport.check1_parity.passed'),true);
            if(process.env.SCREENSHOTS) {
                await delay(100);
                const image=await command('Page.captureScreenshot');
                fs.mkdirSync(process.env.SCREENSHOTS,{recursive:true});
                fs.writeFileSync(path.join(process.env.SCREENSHOTS,name+'.png'),Buffer.from(image.data,'base64'));
            }
        }
        console.log('Chromium: editor JSON, pilihan Door/Gate/Sensor, 3 state, 4 transisi, initial Closed dan paritas DOM lulus.');
        async function scenario(model, option, expected) {
            const raw=JSON.stringify(model);
            await evaluate('jsonEditor.value='+JSON.stringify(raw)+';jsonEditor.dispatchEvent(new Event("input"))');
            await delay(500);
            await evaluate('scenario.selectedIndex=[...scenario.options].findIndex(o=>o.text.includes('+JSON.stringify(option)+'));scenario.dispatchEvent(new Event("change"))');
            assert.equal(await evaluate('buildRunBtn.disabled'),false,await evaluate('translationLog.textContent+" "+toolchain.textContent'));
            await evaluate('buildRunBtn.click()');
            for(let i=0;i<250 && await evaluate('buildRunBtn.disabled');i++) await delay(200);
            const output=await evaluate('programLog.textContent');
            assert.ok(output.includes(expected) && output.includes('exit 0'), output+' '+await evaluate('buildLog.textContent'));
            console.log(option,expected);
        }
        const door=JSON.parse(fs.readFileSync(path.join(__dirname,'../examples/door_model.json')));
        await scenario(door,'Urutan event','Closed\nOpen\nClosed\nLocked\nClosed');
        const calc=JSON.parse(fs.readFileSync(path.join(__dirname,'../examples/calculator.json')));
        await scenario(calc,'add()', '5\n');
        calc.classes[0].operations[0].body='return a - b';
        await scenario(calc,'add()', '-1\n');
        const regression=await evaluate('new CompilerTests().runAll()');
        assert.equal(regression.failed,0,JSON.stringify(regression.results.filter(r=>!r.passed)));
    } finally {
        if(server) server.kill();
        if(ws && ws.readyState===WebSocket.OPEN) { ws.send(JSON.stringify({id:99999,method:"Browser.close"})); await delay(400); ws.close(); }
        const closed=once(browser,'close');
        browser.kill();
        await Promise.race([closed,delay(1500)]);
        try { fs.rmSync(profile,{recursive:true,force:true,maxRetries:5,retryDelay:200}); } catch(e) { console.warn("Profil sementara masih digunakan",profile); }
    }
}
run().catch(err=>{console.error(err);process.exitCode=1;});

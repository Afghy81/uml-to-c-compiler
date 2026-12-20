'use strict';

const scenarioTypes = new Map([
    ...['int','integer','int32_t','uml_integer_t'].map(t=>[t,'integer']),
    ...['bool','boolean','uml_boolean_t'].map(t=>[t,'boolean']),
    ...['real','float','uml_real_t'].map(t=>[t,'float']),
    ...['string','uml_string_t','umlstring'].map(t=>[t,'string']),
    ['double','double'], ['void','void']
]);
function scenarioType(type) { return scenarioTypes.get(String(type || 'int').toLowerCase()); }
function scenarioParameterType(p) { return scenarioType(p.type || p.data_type); }
function modelScenarios(model) {
    const result = [{label:'Inisialisasi model',kind:'init'}];
    for (const cls of model.classes) {
        if (cls.is_active && cls.state_machine?.events?.length) {
            result.push({label:cls.name+' · Urutan event',kind:'events',cls});
        }
        for (const op of cls.operations || []) {
            if (scenarioType(op.return_type || 'void') && (op.parameters || []).every(p=>
                ['integer','boolean','float','double','string'].includes(scenarioParameterType(p)))) {
                result.push({label:cls.name+' · '+op.name+'()',kind:'call',cls,op});
            }
        }
    }
    return result;
}
function scenarioSample(p,i) {
    const t=scenarioParameterType(p);
    if (t==='string') return 'contoh';
    if (t==='boolean') return true;
    return i+2;
}
function scenarioArguments(scenario) {
    if (scenario.kind==='events') {
        const events=scenario.cls.state_machine.events;
        if (!events.some(e=>e.parameters?.length)) return events.map(e=>e.name).join(', ');
        return JSON.stringify(events.map(e=>e.parameters?.length ? {event:e.name,payload:
            Object.fromEntries(e.parameters.map((p,i)=>[p.name,scenarioSample(p,i)]))} : e.name));
    }
    if (scenario.kind==='call') return (scenario.op.parameters || []).map((p,i)=>JSON.stringify(scenarioSample(p,i))).join(', ');
    return '';
}
function scenarioIdentifier(name) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw Error('Identitas C tidak valid: '+name);
    return name;
}
// Use fixed-width octal escapes for bytes that cannot be safely written into a C99 literal.
function scenarioString(value) {
    if (value.includes('\0')) throw Error('String tidak dapat memuat karakter NUL');
    const bytes=new TextEncoder().encode(value);
    return '"'+Array.from(bytes,b=>b>=32 && b<=126 && ![34,63,92].includes(b)
        ? String.fromCharCode(b) : '\\'+b.toString(8).padStart(3,'0')).join('')+'"';
}
function scenarioValue(param,value,lines,local) {
    const type=scenarioParameterType(param);
    if (type==='string' && typeof value==='string') {
        const literal=scenarioString(value);
        lines.push('    uml_string_t '+local+';',
            '    if (sizeof('+literal+') > UML_MAX_STRING_LEN) { fputs("String terlalu panjang\\n",stderr); return 2; }',
            '    uml_string_set(&'+local+', '+literal+');');
        return local;
    }
    if (type==='boolean' && typeof value==='boolean') return String(value);
    if (type==='integer' && Number.isInteger(value) && value>=-2147483648 && value<=2147483647) return String(value);
    if (type==='double' && Number.isFinite(value)) return String(value);
    if (type==='float' && Number.isFinite(value) && Number.isFinite(Math.fround(value))) return String(value);
    throw Error('Nilai '+param.name+' tidak sesuai tipe '+(param.type || param.data_type));
}
function scenarioEventList(text) {
    if (!text.trim()) return [];
    if (!text.trimStart().startsWith('[')) return text.split(',').map(s=>s.trim());
    const list=JSON.parse(text);
    if (!Array.isArray(list)) throw Error('Isi urutan event dengan array JSON');
    return list;
}
function scenarioEvent(lines,cls,step,i) {
    const text=typeof step==='string';
    if (!text && (!step || typeof step.event!=='string')) throw Error('Format event tidak valid');
    const ev=cls.state_machine.events.find(e=>e.name===(text?step:step.event));
    if (!ev) throw Error('Event tidak ditemukan pada '+cls.name);
    const fields=ev.parameters || [];
    const payload=text?{}:(step.payload ?? {});
    if (typeof payload!=='object' || Array.isArray(payload) || Object.keys(payload).length!==fields.length ||
        fields.some(p=>!Object.hasOwn(payload,p.name))) throw Error('Payload '+ev.name+' memerlukan '+fields.map(p=>p.name).join(', '));
    const token=cls.name.toUpperCase()+'_EVENT_'+scenarioIdentifier(ev.name).toUpperCase();
    if (!fields.length) lines.push('    '+cls.name+'_dispatch_event(&obj, '+token+');');
    else {
        const msg='message_'+i;
        lines.push('    '+cls.name+'_Message '+msg+' = {.target=&obj, .evt='+token+'};');
        fields.forEach((p,j)=>{
            const value=scenarioValue(p,payload[p.name],lines,'arg_'+i+'_'+j);
            lines.push('    '+msg+'.payload.'+ev.name+'.'+scenarioIdentifier(p.name)+' = '+value+';');
        });
        lines.push('    '+cls.name+'_send('+msg+');');
    }
    lines.push('    trace(&obj);');
}
function scenarioMain(original,scenario,argsText) {
    if (scenario.kind==='init') return original;
    const {cls,op}=scenario;
    const name=scenarioIdentifier(cls.name);
    const lines=['#include <stdio.h>','#include "'+name+'.h"'];
    if (scenario.kind==='events') {
        lines.push('static void trace('+name+'_t *obj) {','    switch (obj->current_state) {');
        for (const state of cls.state_machine.states) {
            const sanitize=typeof module==='undefined' ? _sanitizeCIdent : require('./compiler.js')._sanitizeCIdent;
            const ident=sanitize(state.name).toUpperCase();
            lines.push('    case '+name.toUpperCase()+'_STATE_'+ident+': puts('+scenarioString(state.name)+'); break;');
        }
        lines.push('    default: puts("Unknown state"); break;','    }','}');
    }
    lines.push('int main(void) {','    '+name+'_t obj;','    '+name+'_init(&obj);');
    if (scenario.kind==='events') {
        lines.push('    trace(&obj);');
        scenarioEventList(argsText).forEach((step,i)=>scenarioEvent(lines,cls,step,i));
    } else {
        let args;
        try { args=JSON.parse('['+argsText+']'); }
        catch { throw Error('Gunakan nilai JSON dipisahkan koma. Apit string dengan tanda petik ganda.'); }
        const params=op.parameters || [];
        if (args.length!==params.length) throw Error('Isi '+params.length+' argumen, pisahkan dengan koma.');
        const values=params.map((p,i)=>scenarioValue(p,args[i],lines,'arg_'+i));
        const call=name+'_'+scenarioIdentifier(op.name)+'('+['&obj',...values].join(', ')+')';
        switch (scenarioType(op.return_type || 'void')) {
            case 'void': lines.push('    '+call+';'); break;
            case 'string': lines.push('    uml_string_t result = '+call+';','    puts(uml_string_get(&result));'); break;
            case 'boolean': lines.push('    puts('+call+' ? "true" : "false");'); break;
            default: lines.push('    printf("%.17g\\n", (double)'+call+');');
        }
    }
    return [...lines,'    return 0;','}',''].join('\n');
}
if (typeof module!=='undefined') module.exports={modelScenarios,scenarioArguments,scenarioMain};

'use strict';
const Oal = (() => {
    const keywords = new Set(('across and any assign assigner break bridge by cardinality class continue create creator delete each elif else empty end event false for from generate if in instance instances many not not_empty object of one or param rcvd_evt relate related return select selected self to transform true unrelate using where while').split(' '));
    function error(token, message) {
        throw new Error('OAL baris ' + token.line + ', kolom ' + token.column + ': ' + message + ' (' + token.raw + ')');
    }
    function lex(source) {
        const pattern = /\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\["\\nrt]|[^"\\\r\n])*"|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?[fF]?|[A-Za-z_]\w*|->|::|==|!=|<=|>=|[()[\].,;:?!+*/%=<>-]|./gy;
        const tokens = [];
        let line = 1, column = 1;
        for (const [raw] of source.matchAll(pattern)) {
            const token = {raw,line,column,kind:raw};
            if (/^[A-Za-z_]/.test(raw)) {
                const lower = raw.toLowerCase();
                token.kind = keywords.has(lower) && [lower,lower.toUpperCase(),lower[0].toUpperCase()+lower.slice(1)].includes(raw) ? lower : 'id';
            } else if (/^(?:\d|\.\d)/.test(raw)) token.kind = 'number';
            else if (raw.startsWith('"') && raw.length > 1) token.kind = 'string';
            if (!/^\s|^\/\/|^\/\*/.test(raw)) tokens.push(token);
            const lines = raw.split('\n');
            line += lines.length-1;
            column = lines.length === 1 ? column+raw.length : 1+lines.at(-1).length;
        }
        tokens.push({kind:'eof',raw:'EOF',line,column});
        return tokens;
    }
    const precedence = {or:1,and:2,'==':3,'!=':3,'<':4,'>':4,'<=':4,'>=':4,'+':5,'-':5,'*':6,'/':6,'%':6};
    class Parser {
        constructor(source) { this.tokens=lex(source); this.i=0; }
        get token() { return this.tokens[this.i]; }
        at(...kinds) { return kinds.includes(this.token.kind); }
        take(kind) {
            const t=this.token;
            if(kind && t.kind!==kind) error(t,'Diharapkan '+kind);
            this.i++; return t;
        }
        accept(kind) { if(this.at(kind)){ this.take(); return true; } return false; }
        arguments() {
            this.take('(');
            const args=[];
            if(!this.at(')')) do {
                const name=this.take('id');this.take(':');
                args.push({name,value:this.expr()});
            } while(this.accept(','));
            this.take(')');return args;
        }
        expr(min=0) {
            const t=this.take();
            let node;
            if(t.kind==='('){ node=this.expr(); this.take(')'); }
            else if(['not','-','+','empty','not_empty','cardinality'].includes(t.kind)) node={kind:'unary',t,arg:this.expr(7)};
            else if(['id','param','self','selected','rcvd_evt','true','false','number','string'].includes(t.kind)) node={kind:'value',t};
            else error(t,'Ekspresi diharapkan');
            while(this.at('.','->','::')){
                const access=this.take();
                const field=this.take('id');
                node=this.at('(') ? {kind:'call',t:field,target:node,method:field,access,args:this.arguments()} : {kind:'member',t:field,obj:node};
            }
            while(Object.hasOwn(precedence,this.token.kind) && precedence[this.token.kind]>=min){
                const op=this.take();
                node={kind:'binary',t:op,left:node,right:this.expr(precedence[op.kind]+1)};
            }
            if(min===0 && this.accept('?')){
                const yes=this.expr(); this.take(':');
                node={kind:'conditional',t,test:node,yes,no:this.expr()};
            }
            return node;
        }
        endStatement() {
            if(this.accept(';') || this.at('eof') || this.token.line>this.tokens[this.i-1].line) return;
            error(this.token,'Diharapkan akhir pernyataan');
        }
        block(stops=['eof']) {
            const nodes=[];
            while(!this.at(...stops)){
                if(this.at('eof')) error(this.token,'Blok belum ditutup');
                if(this.accept(';')) continue;
                nodes.push(this.statement());
                this.endStatement();
            }
            return nodes;
        }
        statement() {
            const t=this.token, kind=t.kind;
            if(this.accept('if')){
                const branches=[];
                do {branches.push({test:this.expr(),body:this.block(['elif','else','end'])});} while(this.accept('elif'));
                const otherwise=this.accept('else') ? this.block(['end']) : [];
                this.take('end'); this.take('if'); return {kind,t,branches,otherwise};
            }
            if(this.accept('while')){
                const test=this.expr(),body=this.block(['end']); this.take('end');this.take('while');return {kind,t,test,body};
            }
            if(this.accept('for')){
                this.take('each');const name=this.take('id'); this.take('in');const set=this.take('id'),body=this.block(['end']);
                this.take('end');this.take('for');return {kind,t,name,set,body};
            }
            if(this.accept('return')) return {kind,t,arg:this.at(';','eof')?null:this.expr()};
            if(this.accept('break') || this.accept('continue')) return {kind,t};
            if(kind==='generate' || kind==='create' && this.tokens[this.i+1]?.kind==='event'){
                this.take();
                let name=null;
                if(kind==='create'){this.take('event');this.take('instance');name=this.take('id');this.take('of');}
                const code=this.take('id');
                if(kind==='generate' && !this.at(':','(','to')) return {kind:'sendSaved',t,name:code};
                const meaning=this.accept(':')?this.take('id'):null;
                const args=[];
                if(this.accept('(')){
                    if(!this.at(')')) do{const name=this.take('id');this.take(':');args.push({name,value:this.expr()});}while(this.accept(','));
                    this.take(')');
                }
                this.take('to');const dest=this.take();
                const mode=this.at('class','creator')?this.take().kind:null;
                return {kind:'event',t,name,code,meaning,dest,mode,args};
            }
            if(this.accept('create') || this.accept('delete')){
                this.take('object');this.take('instance');const name=this.take('id');let target;
                if(kind==='create'){this.take('of');target=this.take('id');}
                return {kind,t,name,target};
            }
            if(this.accept('select')){
                const mode=this.take();
                if(!['any','one','many'].includes(mode.kind)) error(mode,'Mode select tidak valid');
                const name=this.take('id');let source,target,links=[];
                if(this.accept('from')){this.take('instances');this.take('of');target=this.take('id');}
                else {this.take('related');this.take('by');source=this.take(); do {
                    this.take('->');target=this.take('id');this.take('[');const rel=this.take('id');this.take(']');links.push({target,rel});
                } while(this.at('->'));}
                const filter=this.accept('where')?this.expr():null;
                return {kind,t,mode,name,target,source,links,filter};
            }
            if(this.accept('relate') || this.accept('unrelate')){
                const source=this.take();this.take(kind==='relate'?'to':'from');const dest=this.take();this.take('across');const rel=this.take('id');
                const association=this.accept('using') ? this.take('id') : null;
                return {kind,t,source,dest,rel,association};
            }
            const prefix=this.at('bridge','transform') ? this.take().kind : null;
            if(!prefix)this.accept('assign');
            const lhs=this.expr();
            if(lhs.kind==='call') {lhs.prefix=prefix;return {kind:'invoke',t,call:lhs};}
            this.take('=');
            const rhs=this.expr();
            if(prefix && rhs.kind!=='call')error(t,'Pemanggilan operasi diperlukan');
            if(prefix)rhs.prefix=prefix;
            return {kind:'assign',t,lhs,rhs};
        }
    }
    function compile(source,ctx) {
        const ast=new Parser(source).block();
        const {cls,model,op,mapType,rels}=ctx;
        const scopes=[new Map()], params=new Map((op.parameters||[]).map(p=>[p.name,{type:mapType(p.type),c:p.name}]));
        let eventMessageId=0,stringArgumentId=0;
        const object=c=>c.name+'_t*';
        const enumForType=type=>(model.enumerations||[]).find(en=>mapType(en.name||en.enum_name)===type);
        const enumConstant=(type,value,t)=>{
            const en=enumForType(type);
            if(!en || value.type!=='literal') return value;
            let literal;
            try { literal=JSON.parse(value.c); }
            catch { error(t,'Literal enumerasi tidak valid'); }
            const member=(en.values||en.enumerators||en.literals||[]).find(item=>
                (typeof item==='string'?item:item.name||item.enum_name||item.literal)===literal);
            if(!member) error(t,'Nilai enumerasi tidak dikenal: '+type+'.'+literal);
            const enumName=String(en.name||en.enum_name).replace(/[^A-Za-z0-9_]+/g,'_').toUpperCase();
            const memberName=String(typeof member==='string'?member:member.name||member.enum_name||member.literal).replace(/[^A-Za-z0-9_]+/g,'_');
            return ref(type,enumName+'_'+memberName.toUpperCase());
        };
        const coerce=(type,value,t)=>{
            const converted=enumConstant(type,value,t);
            if(type==='uml_string_t' && converted.type==='literal') return converted;
            if(!compatible(type,converted.type)) error(t,'Tipe nilai tidak cocok: diharapkan '+type);
            return converted;
        };
        const findClass=t=>model.classes.find(c=>[c.name,c.key_letters,c.KL].includes(t.raw))||error(t,'Kelas tidak dikenal');
        const ref=(type,c)=>({type,c});
        const lookup=t=>{
            if(t.kind==='self') {if(op.is_class || op.scope==='class' || op.instance_based===false) error(t,'self memerlukan operasi instance'); return ref(object(cls),'self');}
            for(const s of scopes.slice().reverse()) if(s.has(t.kind==='selected'?'selected':t.raw)) return s.get(t.kind==='selected'?'selected':t.raw);
            return params.get(t.raw)||error(t,'Nama tidak dikenal');
        };
        const number=t=>['int32_t','int','float','double','bool','int64_t','uint32_t'].includes(t);
        const compatible=(a,b)=>a===b || number(a)&&number(b);
        function expr(n) {
            const t=n.t,k=t.kind;
            if(n.kind==='call'){
                const isStatic=n.access.kind==='::';
                const kl=isStatic && n.target.t.raw;
                const method=n.method.raw;
                const args=n.args;
                if(isStatic && n.prefix==='bridge' && kl!=='LOG' && kl!=='MATH'){
                    const c=findClass(n.target.t);
                    if(!c.is_external) error(t,'bridge hanya dapat memanggil kelas eksternal');
                    const fn=c.operations?.find(o=>o.name===method);
                    if(!fn || !fn.body) error(t,'Binding bridge tidak tersedia untuk '+kl+'::'+method);
                    const values=['NULL'],seen=new Set();
                    for(const p of fn.parameters||[]){
                        const a=args.find(a=>a.name.raw===p.name);
                        if(!a || seen.has(a))error(t,'Parameter bridge diperlukan');
                        seen.add(a);
                        values.push(stringArgument(mapType(p.type),expr(a.value),t).c);
                    }
                    if(args.length!==seen.size)error(t,'Parameter bridge tidak cocok');
                    return ref(mapType(fn.return_type||'void'),c.name+'_'+fn.name+'('+values.join(', ')+')');
                }
                if(isStatic && n.prefix!=='transform' && (kl==='LOG' || kl==='MATH')){
                    const bindings={
                        'LOG::LogInfo':{parameter:'message',result:'void',type:'string'},
                        'MATH::abs':{parameter:'value',result:'int32_t',type:'int32_t'}
                    };
                    const binding=bindings[kl+'::'+method];
                    if(!binding || args.length!==1 || args[0].name.raw!==binding.parameter)error(t,'Binding bridge atau parameter tidak cocok');
                    const a=expr(args[0].value);
                    if(binding.type==='string'){
                        if(!['literal','uml_string_t'].includes(a.type))error(t,'String diperlukan');
                        return ref('void','(void)puts('+(a.type==='literal'?a.c:'uml_string_get(&'+a.c+')')+')');
                    }
                    if(a.type!==binding.type)error(t,'Tipe parameter bridge tidak cocok');
                    return ref(binding.result,'abs('+a.c+')');
                }
                if(n.prefix==='bridge')error(t,'Binding bridge tidak tersedia');
                const v=isStatic?null:expr(n.target);
                const c=isStatic?findClass(n.target.t):model.classes.find(c=>object(c)===v.type);
                const fn=c?.operations?.find(o=>o.name===method);
                if(!fn)error(t,'Operasi tidak dikenal');
                if(Boolean(fn.is_class || fn.scope==='class' || fn.instance_based===false)!==isStatic)error(t,'Konteks operasi kelas/instance tidak cocok');
                const values=[isStatic?'NULL':v.c],seen=new Set();
                for(const p of fn.parameters||[]){
                    const a=args.find(a=>a.name.raw===p.name);
                    if(!a || seen.has(a))error(t,'Parameter diperlukan');seen.add(a);
                    const val=stringArgument(mapType(p.type),expr(a.value),t);
                    values.push(val.c);
                }
                if(args.length!==seen.size)error(t,'Jumlah parameter tidak cocok');
                return ref(mapType(fn.return_type||'void'),c.name+'_'+fn.name+'('+values.join(', ')+')');
            }
            if(n.kind==='value'){
                if(k==='true'||k==='false') return ref('bool',k);
                if(k==='number') return ref(/[.ef]/i.test(t.raw)?'double':'int32_t',t.raw);
                if(k==='string') return ref('literal',t.raw);
                return lookup(t);
            }
            if(n.kind==='member'){
                if(n.obj.kind==='value' && n.obj.t.kind==='param') return params.get(t.raw)||error(t,'Parameter tidak dikenal');
                if(n.obj.kind==='value' && n.obj.t.kind==='rcvd_evt'){
                    const p=ctx.event?.parameters?.find(p=>p.name===t.raw);
                    if(!p)error(t,'Payload event tidak tersedia');
                    return ref(mapType(p.type),'payload.'+ctx.event.name+'.'+p.name);
                }
                const base=expr(n.obj), owner=model.classes.find(c=>object(c)===base.type);
                const attr=owner?.attributes?.find(a=>a.name===t.raw);
                if(!attr) error(t,'Atribut tidak dikenal');
                return ref(mapType(attr.type),base.c+'->'+t.raw);
            }
            if(n.kind==='unary'){
                const a=expr(n.arg);
                if(['empty','not_empty','cardinality'].includes(k)){
                    const size=a.type.startsWith('set:')?a.c+'_count':a.type.endsWith('*')?'('+a.c+' != NULL)':error(t,'Referensi atau koleksi diperlukan');
                    return k==='cardinality'?ref('int32_t',size):ref('bool','('+size+(k==='empty'?' == 0)':' != 0)'));
                }
                if(k==='not'){
                    if(a.type!=='bool')error(t,'Operan not harus bertipe boolean');
                    return ref('bool','(!'+a.c+')');
                }
                if(!number(a.type)) error(t,'Operan numerik diperlukan');
                return ref(a.type,'('+k+a.c+')');
            }
            if(n.kind==='conditional'){
                const test=expr(n.test),yes=expr(n.yes),no=expr(n.no);
                if(test.type!=='bool'||!compatible(yes.type,no.type))error(t,'Tipe conditional tidak cocok');
                return ref(yes.type,'('+test.c+' ? '+yes.c+' : '+no.c+')');
            }
            const a=expr(n.left),b=expr(n.right),opC={and:'&&',or:'||'}[k]||k;
            if(k==='and'||k==='or'){
                if(a.type!=='bool'||b.type!=='bool')error(t,'Operan logika harus bertipe boolean');
                return ref('bool','('+a.c+' '+opC+' '+b.c+')');
            }
            const enumA=enumForType(a.type), enumB=enumForType(b.type);
            if(enumA && b.type==='literal' && ['==','!='].includes(k)) return ref('bool','('+a.c+' '+k+' '+enumConstant(a.type,b,t).c+')');
            if(enumB && a.type==='literal' && ['==','!='].includes(k)) return ref('bool','('+enumConstant(b.type,a,t).c+' '+k+' '+b.c+')');
            if(enumA || enumB){
                if(!enumA || !enumB || a.type!==b.type || !['==','!='].includes(k)) error(t,'Perbandingan enumerasi tidak valid');
                return ref('bool','('+a.c+' '+k+' '+b.c+')');
            }
            if(['==','!='].includes(k) && [a.type,b.type].every(t=>t==='literal'||t==='uml_string_t')){
                const chars=v=>v.type==='literal'?v.c:'uml_string_get(&'+v.c+')';
                return ref('bool','(strcmp('+chars(a)+', '+chars(b)+') '+k+' 0)');
            }
            if(!number(a.type)||!number(b.type)) error(t,'Operan numerik diperlukan');
            return ref(precedence[k]<=4?'bool':[a.type,b.type].includes('double')?'double':[a.type,b.type].includes('float')?'float':'int32_t','('+a.c+' '+opC+' '+b.c+')');
        }
        const out=[];
        function stringArgument(type,value,t) {
            const converted=coerce(type,value,t);
            if(type!=='uml_string_t' || converted.type!=='literal') return converted;
            let name;
            do { name='__oal_string_arg_'+stringArgumentId++; } while(params.has(name));
            out.push('uml_string_t '+name+' = {0};','uml_string_set(&'+name+', '+converted.c+');');
            return ref(type,name);
        }
        function define(t,type) {
            const prior=scopes.slice().reverse().map(s=>s.get(t.raw)).find(Boolean);
            if(prior){if(!compatible(type,prior.type)) error(t,'Tipe variabel berubah');return prior.c;}
            const c='v_'+t.raw;
            scopes.at(-1).set(t.raw,ref(type,c));
            if(type.startsWith('set:')) out.push(type.slice(4)+' '+c+'[UML_MAX_INSTANCES];','size_t '+c+'_count = 0;');
            else out.push(type+' '+c+';');
            return c;
        }
        function relation(t,base,target) {
            const owner=model.classes.find(c=>object(c)===base.type);
            const id=model.relationships.findIndex((r,i)=>(r.name||'R'+(i+1))===t.raw);
            if(id<0)error(t,'Relasi tidak dikenal');
            const r=model.relationships[id];
            const roles=[r.source,r.target,r.association_class];
            const from=roles.indexOf(owner?.name);
            const to=roles.findIndex((name,i)=>name===target.name && i!==from);
            if(from<0 || to<0)error(t,'Endpoint relasi tidak cocok');
            return {id,r,from,to};

        }
        const booleanCondition=n=>{
            const test=expr(n);
            if(test.type!=='bool')error(n.t,'Kondisi harus bertipe boolean');
            return test.c;
        };
        function block(nodes,depth=0) {
            scopes.push(new Map());
            for(const n of nodes){
                const {kind,t}=n;
                if(kind==='assign'){
                    const r=expr(n.rhs);
                    if(r.type==='void')error(t,'Operasi tidak mengembalikan nilai');
                    let l;
                    if(n.lhs.kind==='value' && n.lhs.t.kind==='id' && !params.has(n.lhs.t.raw)) {
                        const type=r.type==='literal'?'uml_string_t':r.type;
                        l=ref(type,define(n.lhs.t,type));
                    } else if(n.lhs.kind==='member' || n.lhs.kind==='value' && params.has(n.lhs.t.raw)) l=expr(n.lhs);
                    else error(t,'Target assignment tidak valid');
                    const value=coerce(l.type,r,t);
                    if(l.type==='uml_string_t' && value.type==='literal')out.push('uml_string_set(&'+l.c+', '+value.c+');');
                    else out.push(l.c+' = '+value.c+';');
                } else if(kind==='return'){
                    const expected=mapType(op.return_type||'void');
                    const raw=n.arg&&expr(n.arg);
                    if(expected==='uml_string_t' && raw?.type==='literal'){
                        out.push('{','uml_string_t __oal_return_string = {0};',
                            'uml_string_set(&__oal_return_string, '+raw.c+');',
                            'return __oal_return_string;','}');
                        continue;
                    }
                    const r=n.arg&&coerce(expected,raw,t);
                    if(!compatible(expected,r?r.type:'void')) error(t,'Tipe return tidak cocok');
                    out.push('return'+(r?' '+r.c:'')+';');
                } else if(kind==='if'){
                    n.branches.forEach((b,i)=>{
                        out.push((i?'else if':'if')+' ('+booleanCondition(b.test)+') {');block(b.body,depth);out.push('}');
                    });
                    if(n.otherwise.length){out.push('else {');block(n.otherwise,depth);out.push('}');}
                } else if(kind==='while'){
                    out.push('while ('+booleanCondition(n.test)+') {');block(n.body,depth+1);out.push('}');
                } else if(kind==='break'||kind==='continue'){
                    if(!depth)error(t,'Pernyataan memerlukan loop');out.push(kind+';');
                } else if(kind==='event'){
                    let c,destination;
                    if(n.mode){
                        c=findClass(n.dest);
                        if(n.mode==='class' && c.class_state_machine)c=model.classes.find(a=>a.assigner_owner===c.name)||error(n.dest,'Mesin kelas tidak tersedia');
                        if(n.mode==='class' && !c.is_assigner)error(n.dest,'Mesin kelas diperlukan');
                        destination=n.mode==='creator'?'NULL':c.name+'_assigner()';
                    } else {
                        const d=lookup(n.dest);c=model.classes.find(c=>object(c)===d.type);destination=d.c;
                    }
                    const event=c?.state_machine?.events.find(e=>(e.event_code===n.code.raw || e.name===n.code.raw || n.meaning && e.name===n.meaning.raw));
                    if(!event || n.meaning && n.meaning.raw!==event.name)error(n.code,'Event tidak dikenal');
                    const fields=[],stringPayloads=[];
                    for(const p of event.parameters||[]){
                        const a=n.args.find(a=>a.name.raw===p.name);
                        if(!a)error(t,'Parameter event tidak lengkap');
                        const payloadType=mapType(p.type);
                        const payloadValue=coerce(payloadType,expr(a.value),t);
                        const field='.payload.'+event.name+'.'+p.name;
                        if(payloadType==='uml_string_t' && payloadValue.type==='literal'){
                            fields.push(field+' = {0}');
                            stringPayloads.push({field,value:payloadValue.c});
                        } else fields.push(field+' = '+payloadValue.c);
                    }
                    if(fields.length!==n.args.length)error(t,'Parameter event tidak cocok');
                    const type=c.name+'_Message';
                    const parts=['.target = '+destination,'.creation = '+(n.mode==='creator'?'true':'false'),'.evt = '+c.name.toUpperCase()+'_EVENT_'+event.name.toUpperCase(),...fields];
                    const value='('+type+'){'+parts.join(', ')+'}';
                    const message=n.name?define(n.name,type):'__oal_event_message_'+eventMessageId++;
                    if(n.name)out.push(message+' = '+value+';');
                    else out.push('{',type+' '+message+' = '+value+';');
                    for(const payload of stringPayloads)
                        out.push('uml_string_set(&'+message+payload.field+', '+payload.value+');');
                    if(!n.name)out.push(c.name+'_send('+message+');','}');
                } else if(kind==='sendSaved'){
                    const v=lookup(n.name),c=model.classes.find(c=>c.name+'_Message'===v.type);
                    if(!c)error(n.name,'Instance event diperlukan');out.push(c.name+'_send('+v.c+');');
                } else if(kind==='create'){
                    const c=findClass(n.target),v=define(n.name,object(c));
                    out.push(v+' = '+c.name+'_create();',
                        'if (!'+v+') { UML_ERROR_HOOK(UML_ERR_POOL_EXHAUSTED, "Object pool exhausted for '+c.name+'"); abort(); }');
                } else if(kind==='delete'){
                    const v=lookup(n.name),c=model.classes.find(c=>object(c)===v.type);
                    if(!c)error(t,'Instance diperlukan');out.push(c.name+'_destroy('+v.c+');',v.c+' = NULL;');
                } else if(kind==='relate'||kind==='unrelate'){
                    const a=lookup(n.source),b=lookup(n.dest),c=model.classes.find(c=>object(c)===b.type);
                    if(!c)error(t,'Instance diperlukan');const r=relation(n.rel,a,c);
                    if(r.from>1 || r.to>1)error(t,'Relate memerlukan dua endpoint');
                    const assoc=n.association && lookup(n.association);
                    if(r.r.association_class ? assoc?.type!==r.r.association_class+'_t*' : !!assoc)error(t,'Instance kelas asosiasi tidak sesuai');
                    const pair=r.from===0?[a.c,b.c]:[b.c,a.c];
                    const args=[r.id,...pair,assoc?.c||'NULL'];
                    if(kind==='relate')args.push(...[r.r.source_multiplicity,r.r.target_multiplicity].map(m=>/many|star|\*/i.test(m||'1')));
                    out.push((kind==='relate'?'uml_link':'uml_unlink')+'('+args.join(', ')+');');
                } else if(kind==='select'){
                    const c=findClass(n.target),many=n.mode.kind==='many',v=define(n.name,(many?'set:':'')+object(c));
                    out.push(many?v+'_count = 0;':v+' = NULL;','{');
                    if(n.source){
                        let base=lookup(n.source);
                        let count='1', buffer='starts';
                        out.push('void *starts[] = {'+base.c+'};');
                        for(const [i,{target,rel}] of n.links.entries()){
                            const dst=findClass(target), r=relation(rel,base,dst);
                            if(n.mode.kind==='one' && /many|star|\*/i.test((r.to===1?r.r.target_multiplicity:r.r.source_multiplicity)||'1')) error(t,'Select one pada relasi many');
                            const next='stage'+i, size=next+'_count';
                            out.push('void *'+next+'[UML_MAX_INSTANCES]; size_t '+size+'=0;',
                                'for(size_t j=0;j<'+count+';j++) for(size_t k=0;k<UML_MAX_ASSOC_LINKS;k++){',
                                'void *p=uml_navigate('+r.id+', '+buffer+'[j], '+r.from+', '+r.to+', k);',
                            'if(!p) continue;',
                            'size_t l=0;',
                            'while(l<'+size+' && '+next+'[l]!=p) l++;',
                                'if(l=='+size+'){ if(l==UML_MAX_INSTANCES) abort(); '+next+'['+size+'++]=p; }}');
                            buffer=next; count=size; base=ref(object(dst),'');
                        }
                        out.push('for(size_t i=0;i<'+count+';i++){',object(c)+' candidate='+buffer+'[i];');
                    } else {
                        if(n.mode.kind==='one')error(t,'Select one memerlukan navigasi relasi');
                        out.push('for (size_t i=0; i<UML_MAX_INSTANCES; ++i) {',object(c)+' candidate = '+c.name+'_instance_at(i);');
                    }
                    scopes.push(new Map([['selected',ref(object(c),'candidate')]]));
                    const filter=n.filter?' && ('+expr(n.filter).c+')':'';
                    scopes.pop();
                    out.push('if (candidate'+filter+') {',many?v+'['+v+'_count++] = candidate;':v+' = candidate; break;', '}','}','}');
                } else if(kind==='for'){
                    const s=lookup(n.set);
                    if(!s.type.startsWith('set:'))error(t,'Koleksi diperlukan');
                    out.push('for (size_t i=0; i<'+s.c+'_count; ++i) {');
                    scopes.push(new Map());const v=define(n.name,s.type.slice(4));out.push(v+' = '+s.c+'[i];');block(n.body,depth+1);scopes.pop();out.push('}');
                } else if(kind==='invoke'){
                    out.push(expr(n.call).c+';');
                } else error(t,'Binding atau operasi belum tersedia');
            }
            scopes.pop();
        }
        block(ast);
        function returns(nodes){return nodes.some(n=>n.kind==='return'||n.kind==='if'&&n.branches.every(b=>returns(b.body))&&returns(n.otherwise));}
        if(mapType(op.return_type||'void')!=='void'&&!returns(ast)) throw new Error('OAL: jalur tanpa return pada '+op.name);
        return out;
    }
    return {keywords,lex,parse:s=>new Parser(s).block(),compile};
})();
if(typeof module!=='undefined') module.exports=Oal;
if(typeof window!=='undefined') window.Oal=Oal;

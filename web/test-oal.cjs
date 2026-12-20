const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const {UMLToC} = require('./compiler');
const Oal = require('./oal');
const root = path.resolve(__dirname,'..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'uml-oal-'));
let executableNumber = 0;
function run(cmd,args) {
    const p=spawnSync(cmd,args,{cwd:tmp,encoding:'utf8',timeout:30000});
    assert.ifError(p.error); assert.equal(p.status,0,p.stderr);return p.stdout.trim().replace(/\r\n/g,'\n');
}
function execute(model,main,expected) {
    const gen=new UMLToC().compile(JSON.stringify(model));
    assert.equal(gen.success,true,gen.error);
    const files={...gen.files,'main.c':main};
    for(const [name,body] of Object.entries(files)) fs.writeFileSync(path.join(tmp,name),body);
    const exe=path.join(tmp,process.platform==='win32'?`demo-${++executableNumber}.exe`:`demo-${++executableNumber}`);
    run('gcc',['-std=c99','-Wall','-Wextra','-I',root,...Object.keys(files).filter(f=>f.endsWith('.c')),'-o',exe]);
    assert.equal(run(exe,[]),expected);console.log(model.name||model.sub_name||model.sub_id,expected);
}
function executeExpectedFailure(model,main,stderrPattern) {
    const gen=new UMLToC().compile(JSON.stringify(model));
    assert.equal(gen.success,true,gen.error);
    const files={...gen.files,'main.c':main};
    for(const [name,body] of Object.entries(files)) fs.writeFileSync(path.join(tmp,name),body);
    const exe=path.join(tmp,process.platform==='win32'?`demo-${++executableNumber}.exe`:`demo-${++executableNumber}`);
    run('gcc',['-std=c99','-Wall','-Wextra','-I',root,...Object.keys(files).filter(f=>f.endsWith('.c')),'-o',exe]);
    const result=spawnSync(exe,[],{cwd:tmp,encoding:'utf8',timeout:30000});
    assert.ifError(result.error);
    assert.notEqual(result.status,0,'expected executable to terminate nonzero');
    assert.match(result.stderr,stderrPattern,`expected runtime failure diagnostic (status: ${result.status}, signal: ${result.signal})`);
}
const keywords='across and any assign assigner break bridge by cardinality class continue create creator delete each elif else empty end event false for from generate if in instance instances many not not_empty object of one or param rcvd_evt relate related return select selected self to transform true unrelate using where while'.split(' ');
try {
    assert.equal(keywords.length,50);
    assert.equal(new Set(keywords).size,50);
    for(const k of keywords) for(const v of [k,k.toUpperCase(),k[0].toUpperCase()+k.slice(1)]) assert.equal(Oal.lex(v)[0].kind,k);
    assert.equal(Oal.lex('nOt_Empty')[0].kind,'id');
    const load=n=>JSON.parse(fs.readFileSync(path.join(root,'examples',n+'.json'),'utf8'));
    const vending=load('xtuml_vending_full');
    for(const en of vending.enumerations){
        assert.ok(vending.model.some(cls=>cls.type==='class' && cls.attributes?.some(attr=>attr.data_type===en.name)),
            'Enumeration is used by a class: '+en.name);
    }
    execute(load('calculator'),'#include "Calculator.h"\n#include <stdio.h>\nint main(void){Calculator x; Calculator_init(&x); printf("%g %g %g",Calculator_add(&x,2,3),Calculator_div(&x,2,0),Calculator_div(&x,5,2));}', '5 0 2.5');
    execute(load('door_model'),'#include "Door.h"\n#include <stdio.h>\nint main(void){Door x; Door_init(&x); Door_dispatch_event(&x,DOOR_EVENT_LOCK); printf("%d %d", x.current_state,x.is_locked);}', '2 1');
    const body='assign self.total = 0; assign i = 0; while (i < param.limit) assign i = i + 1; if (i == 2) continue; elif (i > 4) break; else assign self.total = self.total + i; end if; end while; return self.total;';
    const counter={name:'Counter',classes:[{name:'Counter',attributes:[{name:'total',type:'int'}],operations:[{name:'sum',parameters:[{name:'limit',type:'int'}],return_type:'int',body}]}]};
    execute(counter,'#include "Counter.h"\n#include <stdio.h>\nint main(void){Counter x; Counter_init(&x); printf("%d ",Counter_sum(&x,6));printf("%d",Counter_sum(&x,0));}', '8 0');
    const enumModel={name:'EnumUse',enumerations:[{name:'PaymentStatus',values:['Waiting','Pending','Completed']}],
        classes:[{name:'Transaction',attributes:[{name:'status',type:'PaymentStatus',default:'Pending'}],
            operations:[{name:'complete',return_type:'PaymentStatus',body:'assign self.status = "Completed"; return self.status;'}]}]};
    const enumResult=new UMLToC().transpile(JSON.stringify(enumModel));
    assert.equal(enumResult.success,true,enumResult.error);
    assert.equal(enumResult.files['Transaction.h'].includes('PaymentStatus status;'),true);
    assert.equal(enumResult.files['UML_Enums.h'].includes('PAYMENTSTATUS_COMPLETED = 2'),true);
    const invalidEnum={name:'InvalidEnum',enumerations:[{name:'Status',values:[]}],classes:[{name:'Record',attributes:[{name:'status',type:'Status'}]}]};
    assert.equal(new UMLToC().transpile(JSON.stringify(invalidEnum)).success,false,'empty enum rejected');
    const invalidEnumDefault={...enumModel,classes:[{...enumModel.classes[0],attributes:[{name:'status',type:'PaymentStatus',default:'Missing'}]}]};
    assert.equal(new UMLToC().transpile(JSON.stringify(invalidEnumDefault)).success,false,'unknown enum default rejected');
    const invalidEnumAssignment={...enumModel,classes:[{...enumModel.classes[0],operations:[{name:'complete',return_type:'PaymentStatus',body:'assign self.status = "Missing"; return self.status;'}]}]};
    assert.equal(new UMLToC().transpile(JSON.stringify(invalidEnumAssignment)).success,false,'unknown OAL enum value rejected');
    execute(enumModel,'#include "Transaction.h"\n#include <stdio.h>\nint main(void){Transaction x;Transaction_init(&x);int before=x.status;int result=Transaction_complete(&x);printf("%d %d %d",before,result,x.status);}',
        '1 2 2');
    const vendingResult=new UMLToC().transpile(JSON.stringify(vending));
    assert.equal(vendingResult.success,true,vendingResult.error);
    assert.ok(vendingResult.files['VendingMachine.c'].includes('PaymentService_createQR(NULL,'));
    execute(vending,'#include "VendingMachine.h"\n#include "Product.h"\n#include <stdio.h>\nint main(void){Product *p=Product_create();VendingMachine *vm=VendingMachine_create();if(!p||!vm)return 2;uml_string_set(&p->productCode,"A");p->price=1.5f;p->stock=1;uml_string_t code={0};uml_string_set(&code,"A");VendingMachine_send((VendingMachine_Message){.target=vm,.evt=VENDINGMACHINE_EVENT_PRODUCTSELECTED,.payload.ProductSelected.p_productCode=code});printf("after-payment-start %d %d\\n",vm->current_state,vm->currentState);VendingMachine_dispatch_event(vm,VENDINGMACHINE_EVENT_PAYMENTSUCCESS);printf("after-dispense %d %d %d\\n",vm->current_state,vm->currentState,p->stock);return 0;}',
        'Payment QR requested\nQR code ready\nafter-payment-start 4 3\nDispenser motor activated\nA\nItem dispensed\nafter-dispense 1 0 0');
    const basket={name:'Store',classes:[{name:'Item',key_letters:'IT',attributes:[{name:'price',type:'int'}]},{name:'Basket',operations:[{name:'test',return_type:'int',body:'create object instance a of IT; create object instance b of IT; a.price = 2; b.price = 3; select many items from instances of IT where selected.price > 0; assign sum = 0; for each item in items sum = sum + item.price; end for; delete object instance a; delete object instance b; return sum;'}]}]};
    execute(basket,'#include "Basket.h"\n#include <stdio.h>\nint main(void){Basket x; Basket_init(&x); printf("%d",Basket_test(&x));}','5');
    const poolExhaustion={name:'Pool exhaustion',classes:[
        {name:'Item',key_letters:'IT'},
        {name:'Probe',operations:[{name:'fill',body:Array.from({length:33},(_,i)=>`create object instance item${i} of IT;`).join('\n')}]}
    ]};
    executeExpectedFailure(poolExhaustion,'#include "Probe.h"\nint main(void){Probe p;Probe_init(&p);Probe_fill(&p);return 0;}',
        /pool exhausted for Item/i);
    const associationLinkExhaustion={name:'Association link extent exhaustion',classes:[
        {name:'Left',key_letters:'LFT'},
        {name:'Right',key_letters:'RGT'},
        {name:'Probe',operations:[{name:'fill',body:Array.from({length:17},(_,i)=>[
            `create object instance left${i} of LFT;`,
            `create object instance right${i} of RGT;`,
            `relate left${i} to right${i} across R1;`
        ].join(' ')).join('\n')}]}
    ],relationships:[{name:'R1',source:'Left',target:'Right',source_multiplicity:'*',target_multiplicity:'*'}]};
    executeExpectedFailure(associationLinkExhaustion,'#include "Probe.h"\nint main(void){Probe p;Probe_init(&p);Probe_fill(&p);return 0;}',
        /(?:relation|association).*link.*extent.*exhaust/i);
    const associationMultiplicity={name:'Association multiplicity violation',classes:[
        {name:'Left',key_letters:'LFT'},
        {name:'Right',key_letters:'RGT'},
        {name:'Probe',operations:[{name:'connect',body:[
            'create object instance left0 of LFT;',
            'create object instance left1 of LFT;',
            'create object instance right of RGT;',
            'relate left0 to right across R1;',
            'relate left1 to right across R1;'
        ].join('\n')}]}
    ],relationships:[{name:'R1',source:'Left',target:'Right',source_multiplicity:'1',target_multiplicity:'*'}]};
    executeExpectedFailure(associationMultiplicity,'#include "Probe.h"\nint main(void){Probe p;Probe_init(&p);Probe_connect(&p);return 0;}',
        /multiplicity/i);
    const queueExhaustion={name:'Event queue exhaustion',classes:[{name:'Emitter',key_letters:'EM',is_active:true,
        state_machine:{states:[
            {name:'Idle',id:0,is_initial:true,entry:Array.from({length:33},()=>'generate EM1:tick() to self;').join('\n')},
            {name:'Done',id:1}
        ],events:[{name:'tick',id:1,event_code:'EM1'}],transitions:[{from:'Idle',to:'Done',event:'tick'}]}}]};
    executeExpectedFailure(queueExhaustion,'#include "Emitter.h"\nint main(void){Emitter e;Emitter_init(&e);return 0;}',
        /Event queue or target unavailable/);
    const relay={name:'Event payload',classes:[{name:'Relay',key_letters:'REL',is_active:true,attributes:[{name:'total',type:'int'}],
        operations:[{name:'trigger',body:'create event instance msg of REL1:set(value:7) to self; generate msg; self.total = 2;'}],
        state_machine:{states:[{name:'Waiting',id:0,is_initial:true},{name:'Ready',id:1,entry:'self.total = self.total + rcvd_evt.value;'}],
        events:[{name:'set',id:1,event_code:'REL1',parameters:[{name:'value',type:'int'}]}],transitions:[{from:'Waiting',to:'Ready',event:'set'}]}}]};
    execute(relay,'#include "Relay.h"\n#include <stdio.h>\nint main(void){Relay x; Relay_init(&x); Relay_trigger(&x); printf("%d",x.total);}','9');
    const relayEnum={name:'Relay enum payload',enumerations:[{name:'PaymentStatus',values:['Pending','Completed']}],
        classes:[{name:'Relay',key_letters:'REL',is_active:true,attributes:[{name:'status',type:'PaymentStatus',default:'Pending'}],
            operations:[{name:'trigger',body:'create event instance msg of REL1:set(status:"Completed") to self; generate msg;'}],
            state_machine:{states:[{name:'Waiting',id:0,is_initial:true},{name:'Ready',id:1,entry:'self.status = rcvd_evt.status;'}],
                events:[{name:'set',id:1,event_code:'REL1',parameters:[{name:'status',type:'PaymentStatus'}]}],
                transitions:[{from:'Waiting',to:'Ready',event:'set'}]}}]};
    execute(relayEnum,'#include "Relay.h"\n#include <stdio.h>\nint main(void){Relay x; Relay_init(&x); Relay_trigger(&x); printf("%d",x.status);}','1');
    const relayString={name:'Relay string payload',classes:[{name:'Relay',key_letters:'REL',is_active:true,attributes:[{name:'code',type:'string'}],
        operations:[{name:'trigger',body:'create event instance msg of REL1:set(code:"A") to self; generate msg;'}],
        state_machine:{states:[{name:'Waiting',id:0,is_initial:true},{name:'Ready',id:1,entry:'self.code = rcvd_evt.code;'}],
            events:[{name:'set',id:1,event_code:'REL1',parameters:[{name:'code',type:'string'}]}],
            transitions:[{from:'Waiting',to:'Ready',event:'set'}]}}]};
    execute(relayString,'#include "Relay.h"\n#include <stdio.h>\nint main(void){Relay x; Relay_init(&x); Relay_trigger(&x); printf("%s %d",uml_string_get(&x.code),uml_string_eq_cstr(&x.code,"A"));}','A 1');
    const relayStringDirect=JSON.parse(JSON.stringify(relayString));
    relayStringDirect.name='Relay direct string payload';
    relayStringDirect.classes[0].operations[0].body='generate REL1:set(code:"A") to self;';
    execute(relayStringDirect,'#include "Relay.h"\n#include <stdio.h>\nint main(void){Relay x; Relay_init(&x); Relay_trigger(&x); printf("%s %d",uml_string_get(&x.code),uml_string_eq_cstr(&x.code,"A"));}','A 1');
    const relations={name:'Enrollment',classes:[
        {name:'Course',key_letters:'CRS',operations:[{name:'check',return_type:'int',body:[
            'create object instance s of Student;', 'create object instance link of Enrollment;',
            'relate self to s across R1 using link;',
            'select many students related by self->Student[R1];',
            'select one course related by link->Course[R1];',
            'if (empty course) return -1; end if;',
            'assign count = cardinality students;',
            'unrelate self from s across R1 using link;',
            'select many remaining related by self->Student[R1];',
            'delete object instance link; delete object instance s;',
            'return count - cardinality remaining;'].join('\n')}]},
        {name:'Student'},{name:'Enrollment'}],relationships:[{name:'R1',source:'Course',target:'Student',association_class:'Enrollment',source_multiplicity:'1',target_multiplicity:'*'}]};
    execute(relations,'#include "Course.h"\n#include <stdio.h>\nint main(void){Course c; Course_init(&c);printf("%d",Course_check(&c));}','1');
    for(const word of ['selfish','className','orderId'])assert.equal(Oal.lex(word)[0].kind,'id');
    assert.equal(Oal.lex('"while" // assign')[0].kind,'string');
    for(const bad of ['break;', 'assign x = selected.price;', 'assign x = rcvd_evt.a;', 'if (true) return 0;']){
        const model={name:'Invalid',classes:[{name:'Bad',operations:[{name:'example',body:bad}]}]};
        const result=new UMLToC().transpile(JSON.stringify(model));
        assert.equal(result.success,false,bad);assert.ok(result.error.includes('OAL'),result.error);
    }
    const stringCondition={name:'StringCondition',classes:[{name:'Probe',operations:[{name:'check',return_type:'int',body:'if ("A") return 0; end if; return 1;'}]}]};
    const stringConditionResult=new UMLToC().transpile(JSON.stringify(stringCondition));
    assert.equal(stringConditionResult.success,false,'string expression rejected as OAL condition');
    assert.ok(stringConditionResult.error.includes('OAL'),stringConditionResult.error);
    const invalidTernaryCondition={name:'InvalidTernaryCondition',classes:[{name:'Probe',operations:[
        {name:'check',return_type:'int',body:'return 1 ? 2 : 3;'}
    ]}]};
    const invalidTernaryConditionResult=new UMLToC().transpile(JSON.stringify(invalidTernaryCondition));
    assert.equal(invalidTernaryConditionResult.success,false,'int expression rejected as OAL ternary condition');
    assert.ok(invalidTernaryConditionResult.error.includes('OAL'),invalidTernaryConditionResult.error);
    for(const body of ['return not 1;','return true and 1;']){
        const invalidBooleanOperand={name:'InvalidBooleanOperand',classes:[{name:'Probe',operations:[
            {name:'check',return_type:'bool',body}
        ]}]};
        const result=new UMLToC().transpile(JSON.stringify(invalidBooleanOperand));
        assert.equal(result.success,false,body);
        assert.ok(result.error.includes('OAL'),result.error);
    }
    const operations=[
        {name:'twice',is_class:true,return_type:'int',parameters:[{name:'value',type:'int'}],body:'return param.value * 2;'},
        {name:'plus',return_type:'int',parameters:[{name:'value',type:'int'}],body:'return self.x + param.value;'},
        {name:'go',return_type:'int',body:'bridge a = MATH::abs(value:-5); transform b = NUM::twice(value:a); self.x=2; transform c = self.plus(value:b); bridge LOG::LogInfo(message:"done"); return c;'}
    ];
    execute({name:'Calls',classes:[{name:'Num',key_letters:'NUM',attributes:[{name:'x',type:'int'}],operations}]},
        '#include "Num.h"\n#include <stdio.h>\nint main(void){Num n;Num_init(&n); printf("%d",Num_go(&n));}','done\n12');
    const stringTransform={name:'String transform',classes:[{name:'Echo',key_letters:'ECH',attributes:[{name:'stored',type:'string'}],operations:[
        {name:'echo',is_class:true,return_type:'string',parameters:[{name:'value',type:'string'}],body:'return param.value;'},
        {name:'greeting',return_type:'string',body:'return "A";'},
        {name:'go',return_type:'string',body:'assign self.stored = "B"; transform value = ECH::echo(value:"A"); return value;'}
    ]}]};
    execute(stringTransform,'#include "Echo.h"\n#include <assert.h>\nint main(void){Echo x;Echo_init(&x);uml_string_t value=Echo_go(&x);uml_string_t greeting=Echo_greeting(&x);assert(uml_string_eq_cstr(&x.stored,"B"));assert(uml_string_eq_cstr(&value,"A"));assert(uml_string_eq_cstr(&greeting,"A"));return 0;}','');
    const machine=(event)=>({states:[{name:'A',id:0,is_initial:true},{name:'B',id:1}],events:[{name:event,id:1}],transitions:[{from:'A',to:'B',event}]});
    const robot={name:'Robot',key_letters:'RB',is_active:true,state_machine:machine('born'),class_state_machine:machine('start'),
        operations:[{name:'go',body:'generate born() to RB creator; generate start() to RB class;'}]};
    execute({name:'Routing',classes:[robot]},'#include "Robot.h"\n#include "Robot_Assigner.h"\n#include <stdio.h>\nint main(void){Robot r;Robot_init(&r);Robot_go(&r);printf("%d %d %d",r.current_state,Robot_instance_at(0)->current_state,Robot_Assigner_assigner()->current_state);}','0 1 1');
    const graph={name:'Links',classes:[{name:'Left',attributes:[]},{name:'Right',attributes:[{name:'ok',type:'bool'}]},{name:'Link',attributes:[]},{name:'Probe',operations:[{name:'go',return_type:'int',body:[
        'create object instance a of Left; create object instance b of Right; create object instance l of Link;',
        'relate a to b across R1 using l; b.ok = true;',
        'select one b2 related by a->Right[R1] where selected.ok;',
        'select many links related by a->Link[R1]; select any first from instances of Right;',
        'if (not_empty first and not_empty b2 and not false or false) assign baseline = cardinality links; else return 0; end if;',
        'unrelate a from b across R1 using l;',
        'select any missing related by a->Right[R1];',
        'if (empty missing) return cardinality links; end if; return 0;'
    ].join('\n')}]}],relationships:[{name:'R1',source:'Left',target:'Right',association_class:'Link',source_multiplicity:'1',target_multiplicity:'1'}]};
    execute(graph,'#include "Probe.h"\n#include <stdio.h>\nint main(void){Probe p;Probe_init(&p);printf("%d",Probe_go(&p));}','1');
    const deleteRelated={name:'Delete related instance',classes:[
        {name:'Left',key_letters:'LFT'},
        {name:'Right',key_letters:'RGT'},
        {name:'Probe',operations:[{name:'check',return_type:'int',body:[
            'create object instance left of LFT;',
            'create object instance right of RGT;',
            'relate left to right across R1;',
            'delete object instance right;',
            'select any remaining related by left->Right[R1];',
            'if (empty remaining) return 1; end if;',
            'return 0;'
        ].join('\n')}]}
    ],relationships:[{name:'R1',source:'Left',target:'Right',source_multiplicity:'1',target_multiplicity:'*'}]};
    execute(deleteRelated,'#include "Probe.h"\n#include <stdio.h>\nint main(void){Probe p;Probe_init(&p);printf("%d",Probe_check(&p));}','1');
    for(const kw of keywords){
        const probe=new UMLToC().compile(JSON.stringify({classes:[{name:'Probe',operations:[{name:'invalid',body:'assign '+kw+' = 2;'}]}]}));
        assert.equal(probe.success,false,'keyword as variable '+kw);
        assert.equal(Oal.lex(kw+'X')[0].kind,'id');
        assert.equal(Oal.lex('// '+kw+'\n"'+kw+'"')[0].kind,'string');
    }
    for(const bad of ['break;','continue;','a=selected.x;','a=rcvd_evt.x;','a=param.x;','while (true) break;', 'bridge MISSING::fn();','generate unknown() to RB class;']){
        const probe=new UMLToC().compile(JSON.stringify({classes:[{name:'Probe',operations:[{name:'invalid',body:bad}]}]}));
        assert.equal(probe.success,false,bad);
    }
} finally {fs.rmSync(tmp,{force:true,recursive:true});}

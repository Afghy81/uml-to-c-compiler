const {test} = require('node:test');
const assert = require('node:assert/strict');
const {resolveDiagramClass,diagramMachines,layoutStateMachine} = require('./state-diagram');
const {parseXtumlFiles} = require('./xtuml_parser');
const {_normalizeXtuml,parseXmlOrXmiToModel,modelToXmlXmi} = require('./compiler');

function pathSegments(path) {
    const tokens=path.match(/[MHV]|-?(?:\d+\.?\d*|\.\d+)/g)||[];
    const segments=[];
    let x=0,y=0;
    for(let i=0;i<tokens.length;){
        const command=tokens[i++];
        if(command==='M'){x=Number(tokens[i++]);y=Number(tokens[i++]);continue;}
        const next=Number(tokens[i++]);
        const point=command==='H'?{x:next,y}:{x,y:next};
        segments.push({x1:x,y1:y,x2:point.x,y2:point.y});
        x=point.x;y=point.y;
    }
    return segments;
}

function segmentCrossesInterior(segment,box) {
    if(segment.y1===segment.y2)
        return segment.y1>box.y+0.1 && segment.y1<box.y+box.h-0.1 &&
            Math.max(Math.min(segment.x1,segment.x2),box.x)<Math.min(Math.max(segment.x1,segment.x2),box.x+box.w)-0.1;
    return segment.x1>box.x+0.1 && segment.x1<box.x+box.w-0.1 &&
        Math.max(Math.min(segment.y1,segment.y2),box.y)<Math.min(Math.max(segment.y1,segment.y2),box.y+box.h)-0.1;
}

function segmentsConflict(a,b,clearance=5) {
    const ah=a.y1===a.y2,bh=b.y1===b.y2;
    if(ah&&bh)
        return Math.abs(a.y1-b.y1)<clearance &&
            Math.max(Math.min(a.x1,a.x2),Math.min(b.x1,b.x2))<=
            Math.min(Math.max(a.x1,a.x2),Math.max(b.x1,b.x2))+clearance;
    if(!ah&&!bh)
        return Math.abs(a.x1-b.x1)<clearance &&
            Math.max(Math.min(a.y1,a.y2),Math.min(b.y1,b.y2))<=
            Math.min(Math.max(a.y1,a.y2),Math.max(b.y1,b.y2))+clearance;
    const h=ah?a:b,v=ah?b:a;
    return v.x1>=Math.min(h.x1,h.x2)-clearance && v.x1<=Math.max(h.x1,h.x2)+clearance &&
        h.y1>=Math.min(v.y1,v.y2)-clearance && h.y1<=Math.max(v.y1,v.y2)+clearance;
}

function boxesOverlap(a,b,padding=0) {
    return a.x<b.x+b.w+padding&&a.x+a.w>b.x-padding&&
        a.y<b.y+b.h+padding&&a.y+a.h>b.y-padding;
}
test('XML menjaga aksi OAL, event berparameter, relasi, dan ID nol',()=>{
    const original=structuredClone(require('../examples/door_model.json'));
    original.enumerations=[{name:'Direction',values:['Left','Right']}];
    const cls=original.classes[0]; cls.class_id=0;
    const sm=cls.state_machine;
    sm.states[0].is_initial=false;sm.states[1].is_initial=true;
    sm.events[0].id=0;sm.events[0].parameters=[{name:'angle',type:'int'}];
    sm.states[0].exit='// A & B\nassign self.is_locked = false;';
    sm.transitions[0].guard='param.angle < 9';
    sm.transitions[0].effect="/* 'quotes' & <tags> */";
    cls.operations[0].body=sm.transitions[0].effect+'\nself.is_locked = true;';
    original.relationships=[{name:'R1',source:'Door',target:'Door',type:'association',source_multiplicity:'1',target_multiplicity:'0..*',relationship_id:17}];
    const restored=parseXmlOrXmiToModel(modelToXmlXmi(original)).model;
    assert.deepEqual(restored.enumerations,original.enumerations);
    assert.equal(restored.relationships[0].target_multiplicity,'0..*');
    assert.equal(restored.relationships[0].relationship_id,17);
    const copy=restored.classes[0];
    assert.equal(copy.class_id,0);assert.equal(copy.operations[0].body,cls.operations[0].body);
    assert.deepEqual(copy.state_machine.events[0],sm.events[0]);
    assert.equal(copy.state_machine.states[0].exit,sm.states[0].exit);
    assert.equal(copy.state_machine.states[0].is_initial,false);
    assert.equal(copy.state_machine.states[1].is_initial,true);
    assert.equal(copy.state_machine.transitions[0].effect,sm.transitions[0].effect);
    assert.equal(copy.state_machine.transitions[0].guard,sm.transitions[0].guard);
});
const model={classes:[
    {name:'VendingMachine',class_id:43,is_active:false},
    {name:'Controller',class_id:0,state_machine:{
        states:[{name:'Idle'},{name:'Ready',is_initial:true}],
        events:[{name:'Start'}],
        transitions:[{from:'Ready',to:'Idle',event:'Start'},
            {from:'Idle',to:'Ready',event:'Reset'}, {from:'Ready',to:'Ready',event:'Tick',guard:'allowed',effect:'count()'}]}},
    {name:'Door',class_id:5,state_machine:{states:[{name:'Closed'}],events:[],transitions:[]}}]};
test('pilihan kelas, kelas pasif, nama state berulang dan ID nol',()=>{
    assert.equal(resolveDiagramClass(model,null).name,'Controller');
    assert.equal(resolveDiagramClass(model,'0').name,'Controller');
    assert.equal(resolveDiagramClass(model,'5').name,'Door');
    assert.equal(diagramMachines(resolveDiagramClass(model,'43')).length,0);
});
test('panah awal, loop dan label mengikuti model',()=>{
    const cls=model.classes[1], sm=cls.state_machine, layout=layoutStateMachine(cls,sm);
    assert.equal(layout.initCircle.target,'Ready');
    assert.equal(layout.stateBoxes.length,2);
    assert.equal(new Set(layout.transitions.map(edge=>edge.path)).size,3);
    const loop=layout.transitions.at(-1);
    assert.notEqual(loop.x1,loop.x2);
    assert.equal(loop.label,'Tick');
    assert.throws(()=>layoutStateMachine(cls,{states:sm.states.map(s=>({...s,is_initial:true}))}),/initial/);
    assert.throws(()=>layoutStateMachine(cls,{...sm,transitions:[{from:'Error',to:'Ready'}]}),/asal/);
});
test('transisi vending memakai jalur siku yang terpisah dan tidak memotong state',()=>{
    const raw=JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname,'..','examples','xtuml_vending_full.json'),'utf8'));
    const model=_normalizeXtuml(raw);
    const cls=model.classes.find(item=>item.name==='VendingMachine');
    const layout=layoutStateMachine(cls,cls.state_machine);
    const routed=layout.transitions.map(edge=>({edge,segments:pathSegments(edge.path)}));
    for(const {edge,segments} of routed){
        assert.ok(segments.length>=1,edge.label+' has a complete route');
        assert.ok(segments.every(segment=>segment.x1===segment.x2||segment.y1===segment.y2),edge.label+' is orthogonal');
        for(const segment of segments) for(const box of layout.stateBoxes){
            assert.equal(segmentCrossesInterior(segment,box),false,edge.label+' crosses state '+box.name);
        }
    }
    for(let i=0;i<routed.length;i++) for(let j=i+1;j<routed.length;j++){
        for(const a of routed[i].segments) for(const b of routed[j].segments)
            assert.equal(segmentsConflict(a,b),false,
                routed[i].edge.label+' overlaps/crosses '+routed[j].edge.label);
    }
    assert.equal(layout.labelBoxes.length,layout.transitions.length);
    for(const label of layout.labelBoxes) {
        assert.ok(label.x>=0&&label.y>=0&&label.x+label.w<=layout.width&&label.y+label.h<=layout.height,
            label.id+' label is inside the diagram bounds');
        for(const box of layout.stateBoxes)
            assert.equal(boxesOverlap(label,box,4),false,label.id+' label overlaps '+box.name);
    }
    for(let i=0;i<layout.labelBoxes.length;i++) for(let j=i+1;j<layout.labelBoxes.length;j++)
        assert.equal(boxesOverlap(layout.labelBoxes[i],layout.labelBoxes[j],5),false,
            layout.labelBoxes[i].id+' label overlaps '+layout.labelBoxes[j].id);
    assert.ok(layout.transitions.every(edge=>!edge.label.includes('/')),
        'transition labels contain event names only');
});
test('impor multi-file menyimpan pemilik, parameter dan body',()=>{
    const files=['Door','Switch'].flatMap(name=>[
        {name:name+'-definition.xtuml',content:'within System is\nclass '+name+' is\ncount : integer;\nend class;\nend within;'},
        {name:name+'-machine.xtuml',content:'within System::'+name+' is\n@event_num(0)\nevent tick(n: integer);\n@state_num(1)\n@dialect("OAL")\nstate Idle is\n// '+name+'\nassign self.count = 0;\nend state;\ntransition Idle [tick] => Idle is\nassign self.count = rcvd_evt.n;\nend transition;\nend within;'}]);
    const m=parseXtumlFiles(files);
    assert.deepEqual(parseXtumlFiles([...files].reverse()),m);
    for(const cls of m.classes) {
        assert.equal(cls.attributes[0].name,'count');
        assert.equal(cls.state_machine.events[0].id,0);
        assert.match(cls.state_machine.states[0].entry,new RegExp(cls.name));
        assert.equal(cls.state_machine.events[0].parameters[0].name,'n');
        assert.match(cls.state_machine.transitions[0].effect,/rcvd_evt/);
    }
    assert.throws(()=>parseXtumlFiles([...files,{name:'conflict.xtuml',content:'within System::Door is\n@state_num(3)\nstate Idle;\nend within;'}]),/Konflik/);
});

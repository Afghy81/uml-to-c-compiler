const {test} = require('node:test');
const assert = require('node:assert/strict');
const {resolveDiagramClass,diagramMachines,layoutStateMachine} = require('./state-diagram');
const {parseXtumlFiles} = require('./xtuml_parser');
const {parseXmlOrXmiToModel,modelToXmlXmi} = require('./compiler');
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
    assert.equal(new Set(layout.transitions.map(edge=>edge.laneY)).size,3);
    const loop=layout.transitions.at(-1);
    assert.notEqual(loop.x1,loop.x2);
    assert.equal(loop.label,'Tick [allowed] / count()');
    assert.throws(()=>layoutStateMachine(cls,{states:sm.states.map(s=>({...s,is_initial:true}))}),/initial/);
    assert.throws(()=>layoutStateMachine(cls,{...sm,transitions:[{from:'Error',to:'Ready'}]}),/asal/);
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

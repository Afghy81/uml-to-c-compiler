/* A state's coordinates and ports are scoped to its owning machine. */
function diagramClassId(cls) {
    return String(cls.class_id ?? cls.id ?? cls.qualified_name ?? cls.name);
}

function diagramMachines(cls) {
    if (!cls || cls.is_active === false) return [];
    return [['instance', cls.state_machine], ['class', cls.class_state_machine || cls.assigner_state_machine]]
        .filter(([, machine]) => machine);
}

function resolveDiagramClass(model, selectedId) {
    const classes = model.classes || [];
    return classes.find(cls => selectedId !== null && diagramClassId(cls) === selectedId)
        || classes.find(cls => diagramMachines(cls).some(([, machine]) => machine.states?.length))
        || classes[0];
}

function layoutStateMachine(cls, machine) {
    if (!machine?.states?.length) return null;
    const initialStates = machine.states.filter(state => state.is_initial);
    if (initialStates.length > 1) throw Error('Terdapat beberapa initial state pada ' + cls.name);
    const initial = initialStates[0] || machine.states[0];
    const states = new Map(machine.states.map(state => [state.name, state]));
    if (states.size !== machine.states.length) throw Error('Nama state ganda pada ' + cls.name);
    const internal = new Map();
    const edges = [];
    const outgoing = new Map();
    for (const [index, transition] of (machine.transitions || []).entries()) {
        const {from, to, guard} = transition;
        const effect = transition.effect || transition.action;
        const label = [transition.label || transition.event, guard && '[' + guard + ']', effect && '/ ' + effect].filter(Boolean).join(' ');
        if (!states.has(from)) throw Error('State asal tidak dikenal: ' + from);
        if (transition.kind === 'internal' || transition.is_internal) {
            if (!internal.has(from)) internal.set(from, []);
            internal.get(from).push(label);
            continue;
        }
        if (!states.has(to)) throw Error('State tujuan tidak dikenal: ' + to);
        edges.push({...transition, label, id:'T' + (index+1)});
        if (!outgoing.has(from)) outgoing.set(from, []);
        outgoing.get(from).push(to);
    }

    const order = [];
    const visited = new Set();
    for (const start of [initial.name, ...states.keys()]) {
        if (visited.has(start)) continue;
        const queue = [start];
        visited.add(start);
        for (let i = 0; i < queue.length; i++) {
            const name = queue[i];
            order.push(name);
            for (const target of outgoing.get(name) || []) {
                if (!visited.has(target)) { visited.add(target); queue.push(target); }
            }
        }
    }
    let x = 110;
    const y = 100 + edges.length * 38;
    const labelBoxes = [];
    const ports = new Map(order.map(name => [name, []]));
    edges.forEach(edge => {ports.get(edge.from).push([edge, 'x1']); ports.get(edge.to).push([edge, 'x2']);});
    const stateBoxes = order.map(name => {
        const state = states.get(name);
        const internalLabels = internal.get(name) || [];
        const bodyLines = [];
        for (const [type, source] of [['entry',state.entry || state.entry_action], ['exit',state.exit || state.exit_action]]) {
            if (source) bodyLines.push(type + ' / ' + source.trim().split('\n')[0].slice(0,60));
        }
        bodyLines.push(...internalLabels);
        const w = Math.max(130, name.length*9 + 56, ...bodyLines.map(line => line.length*8 + 28), (ports.get(name).length+1)*18);
        const h = 50 + bodyLines.length * 18;
        const box = {id:name, name, is_initial:name === initial.name, is_final:state.is_final, bodyLines, w,h,x,y,hHeader:32,selfCount:internalLabels.length,
            action:[state.entry || state.entry_action,state.exit || state.exit_action].filter(Boolean).join('\n')};
        ports.get(name).forEach(([edge, prop], index, list) => {edge[prop] = x + w*(index+1)/(list.length+1);});
        x += w+75;
        return box;
    });
    let right = x;
    edges.forEach((edge,index) => {
        const laneY = y-32-38*index;
        Object.assign(edge,{y1:y,y2:y,laneY, lblW:Math.max(20,edge.label.length*8+14),lblH:20});
        edge.lx = Math.max(24, (edge.x1+edge.x2-edge.lblW)/2);
        edge.ly = laneY-21;
        right = Math.max(right, edge.lx + edge.lblW + 30);
        labelBoxes.push({id:edge.id, x:edge.lx,y:edge.ly,w:edge.lblW,h:20});
    });
    const first = stateBoxes[0];
    return {className:cls.name,stateBoxes, transitions:edges,labelBoxes,
        initCircle:{cx:50,cy:y+first.h/2,r:8,targetX:first.x,targetY:y+first.h/2,target:initial.name},
        totalStatesInJson:states.size,totalTransitionsInJson:(machine.transitions||[]).length,
        width:Math.max(450,right),height:y+Math.max(...stateBoxes.map(box=>box.h))+80};
}
if (typeof module !== 'undefined') module.exports = {diagramClassId,diagramMachines,resolveDiagramClass,layoutStateMachine};
